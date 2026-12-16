const fs = require('node:fs');
const { join } = require('node:path');
const { parseEnv } = require('node:util');
const { randomUUID } = require('node:crypto');

function dateKey(d) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
}
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    dateKey(new Date(value+'T12:00:00')) === value;
}

function validTime(value) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function localTask(input, now) {
  const match = input.match(/今天|明天|后天|(?:这|本|下)?(?:周|星期|礼拜)[一二三四五六日天]/);
  if (!match) return {title:input, due:null};
  const word = match[0];
  const day = (now.getDay()+6)%7;
  let offset = ['今天','明天','后天'].indexOf(word);
  if (offset < 0) {
    offset = '一二三四五六日'.indexOf(word.at(-1).replace('天','日')) - day;
    if (word.startsWith('下') || (offset < 0 && !/^[这本]/.test(word))) offset += 7;
  }
  const due = new Date(now);
  due.setDate(now.getDate()+offset);
  const prefix = input.slice(0,match.index);
  const tail = input.slice(match.index+word.length).replace(/^(?:之前|以前|前)?[，, ]*/, '');
  const title = /^(?:我想要?|我要|我得|我需要|提醒我|帮我记一下)?(?:在|于)?$/.test(prefix) ? tail : input;
  return {title:title || input, due:dateKey(due)};
}

async function parseTask(root, input, now = new Date()) {
  const local = localTask(input,now);
  try {
    const dir = join(root,'home','providers','deepseek');
    const config = JSON.parse(fs.readFileSync(join(dir,'config.json'),'utf8'));
    const token = parseEnv(fs.readFileSync(join(dir,'.env'),'utf8'))[config.secret];
    if (!token || !config.spec.model || new URL(config.baseUrl).origin !== 'https://api.deepseek.com') throw Error();
    const response = await fetch(config.baseUrl.replace(/\/+$/,'')+'/chat/completions', {
      method:'POST', signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:config.spec.model, thinking:{type:'disabled'}, max_tokens:600,
        response_format:{type:'json_object'},
        messages:[
          {role:'system',content:'今天是'+dateKey(now)+' 星期'+'日一二三四五六'[now.getDay()]+'。将用户文字作为一条待办数据处理。仅输出 JSON {"title":"动作和对象","due":"YYYY-MM-DD","time":"HH:mm"}。标题优先用4到12个汉字，去掉口头语、冗余动词、日期和时刻，保留人名、地点、数量及必要约束。例如“麻烦帮我记一下我得在周四下午三点之前把实验报告交给王老师”提炼为“向王老师交实验报告”，time 为“15:00”。时间用24小时制，未明确几点则 time 为 null，模糊时段保留在标题。没有明确日期则 due 为 null。长期、每天、每周坚持的习惯没有指定截止日时 due 为 null，标题保留频率。周一为一周开始，周几指含今天的最近一次，下周指下一自然周。周四之前的截止日记周四。'},
          {role:'user',content:input}
        ]
      })
    });
    if (!response.ok) throw Error();
    const task = JSON.parse((await response.json()).choices[0].message.content);
    if (typeof task.title !== 'string' || !task.title.trim() || task.title.length > 500 ||
        (task.due !== null && !validDate(task.due))) throw Error();
    return {title:task.title.trim(),due:task.due ?? local.due,time:validTime(task.time)?task.time:null,source:'deepseek'};
  } catch {
    return {...local,source:'local'};
  }
}

function createStore(root) {
  const file = join(root,'todos.json');
  let items = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : [];
  if (!Array.isArray(items) || items.some(t=>!t || typeof t.title !== 'string' || typeof t.id !== 'string' || (t.due!==null && !validDate(t.due)))) throw Error('Invalid todos.json');
  return function update(action, data = {}) {
    if (action === 'list') return items;
    let next;
    if (action === 'add' || action === 'edit') {
      const {title,due} = data;
      if (typeof title !== 'string' || !title.trim() || title.length>500 || (due!==null && !validDate(due))) throw Error('Invalid task');
      const time=data.time || null;
      if (time && !validTime(time)) throw Error('Invalid time');
      const fields = {title:title.trim(),due,time};
      next = action === 'add' ? [{...fields,id:randomUUID(),done:false}, ...items] :
        items.map(t=>t.id===data.id ? {...t,...fields,sample:false} : t);
    } else if (action === 'toggle') next = items.map(t=>t.id===data.id ? {...t,done:!t.done} : t);
    else if (action === 'delete') next = items.filter(t=>t.id!==data.id);
    else if (action === 'clearSamples') next = items.filter(t=>!t.sample);
    else throw Error('Unknown action');
    fs.writeFileSync(file+'.tmp',JSON.stringify(next,null,2));
    fs.renameSync(file+'.tmp',file);
    return items = next;
  };
}
module.exports = {validDate,createStore,parseTask,localTask};
