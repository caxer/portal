import{TOOLS,GROUPS}from'./tools.js?v=2eb2c9866649ce66';
const $=i=>document.getElementById(i);
/* 首頁先畫好，不等下面的程式載入 */
const LOCK='<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 11V8a4 4 0 0 1 8 0v3"/><rect x="6" y="11" width="12" height="8.5" rx="2"/></svg>';
const icon=t=>`<a href="${t.href}" title="${t.name}：${t.note}" aria-label="${t.name}，${t.note}"><span class="icon"><svg viewBox="8 -17 184 184" style="background:${t.bg}" aria-hidden="true">${t.art}</svg>${t.ai?LOCK:''}</span><span class="short">${t.short}</span></a>`;
$('tools').innerHTML=GROUPS.map(g=>`<h2>${g}</h2><div class="tools">${TOOLS.filter(t=>t.group===g).map(icon).join('')}</div>`).join('');
/* 小鎖蓋在圖示角落，出現和消失都不會推動版面 */
function showLocks(on){$('tools').classList.toggle('locked',on);for(const t of TOOLS)if(t.ai)$('tools').querySelector(`a[href="${t.href}"]`).setAttribute('aria-label',`${t.name}，${t.note}${on?'，還沒解鎖':''}`)}
function pickView(){const c=location.hash.slice(1).split('&').includes('cards');$('home').hidden=c;$('cards-view').hidden=!c;return c}
pickView();
/* 正式版用專屬連結解鎖的 API key 直接請 Claude 畫（unlock.js）；claude.ai 試用版（有 mode=claude 標記）改用看頁者的 Claude 額度 */
const PLAN=!!document.querySelector('meta[name=mode][content=claude]');
const[api,voice,{LOOK,SIZE,prompt},{Oops,parse,render}]=await Promise.all([PLAN?null:import('./unlock.js?v=2eb2c9866649ce66'),PLAN?null:import('./listen.js?v=2eb2c9866649ce66'),import('./card-prompt.js?v=2eb2c9866649ce66'),import('./card-draw.js?v=2eb2c9866649ce66')]);
const store={get(k,d){try{return JSON.parse(localStorage.getItem('cardmaker.'+k))??d}catch{return d}},set(k,v){try{localStorage.setItem('cardmaker.'+k,JSON.stringify(v));return true}catch{return false}},del(k){try{localStorage.removeItem('cardmaker.'+k)}catch{}}};

/* ---------- 請 Claude 整理並畫成圖卡：提示詞在 card-prompt.js，排字和輸出在 card-draw.js ---------- */
const API_ERR={rate_limit_error:'用得太頻繁，或達到用量上限，請等一下再試。',overloaded_error:'Claude 現在很忙，請等一下再試。',not_found_error:'找不到這個模型，請到「設定」換一個。'};
function apiError(e){return new Oops(api.keyMessage(e)||API_ERR[e?.type]||'Claude 回報錯誤：'+(e?.message||'原因不明'))}
const PRICE={'claude-opus-5-6':[4,20],'claude-sonnet-5-6':[2,10]}; // 每百萬 token 的美元：送出、回來
let cost=0;
async function viaKey(text,signal,onText,images){
  const model=$('model').value,used={};cost=0;
  const content=[...images.map(data=>({type:'image',source:{type:'base64',media_type:'image/jpeg',data}})),{type:'text',text}];
  let r;
  try{r=await api.askClaude({model,max_tokens:64000,stream:true,output_config:{effort:'medium'},messages:[{role:'user',content}]},signal)}
  catch(e){if(e.name==='AbortError')throw e;throw new Oops('連不上 Claude，請確認網路後再試。')}
  if(!r.ok)throw apiError((await r.json().catch(()=>({}))).error);
  const rd=r.body.getReader(),dec=new TextDecoder();let buf='',all='',stop='';
  try{
    for(;;){
      const{done,value}=await rd.read();if(done)break;
      buf+=dec.decode(value,{stream:true});let i;
      while((i=buf.indexOf('\n'))>=0){
        const line=buf.slice(0,i).trim();buf=buf.slice(i+1);
        if(!line.startsWith('data:'))continue;
        const ev=JSON.parse(line.slice(5));
        if(ev.type==='error')throw apiError(ev.error);
        if(ev.type==='content_block_delta'&&ev.delta.type==='text_delta'){all+=ev.delta.text;onText(all)}
        if(ev.type==='message_start')Object.assign(used,ev.message.usage);
        if(ev.type==='message_delta'){stop=ev.delta.stop_reason||stop;Object.assign(used,ev.usage)}
      }
    }
  }catch(e){if(e.name==='AbortError'||e instanceof Oops)throw e;throw new Oops('連線中斷了。產生時請讓畫面保持開著，再試一次。')}
  if(used.output_tokens)cost=(used.input_tokens*PRICE[model][0]+used.output_tokens*PRICE[model][1])/1e6;
  if(stop==='refusal')throw new Oops('Claude 沒辦法整理這個內容，請換一段文字或照片。');
  if(!stop)throw new Oops('連線中斷了。產生時請讓畫面保持開著，再試一次。');
  return all;
}
let sample=null,dict=null;
const SAMPLE_ERR={not_granted:'你沒有允許這個頁面使用 Claude，所以不能產生。',rate_limited:'用得太頻繁，或達到用量上限，請等一下再試。'};
async function viaPlan(text,signal,onText,images){
  const blobs=images.map(data=>new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/jpeg'}));
  try{return(await sample(text,{signal,modelTier:'complex',cache:false,...blobs.length&&{images:blobs},onText:({text})=>onText(text)})).text}
  catch(e){if(signal.aborted){const x=Error();x.name='AbortError';throw x}throw new Oops(SAMPLE_ERR[e?.code]||'這次沒有成功，請再試一次。')}
}

/* ---------- 畫面 ---------- */
let cards=[],now=null,blob=null,url='',ctl=null,et;
const say=$('say'),pick=n=>document.querySelector(`input[name=${n}]:checked`).value;
function tell(t,bad){$('msg').textContent=t||'';$('msg').classList.toggle('bad',!!bad)}
let turn=0;
async function show(card){
  const my=++turn;now=card;let b;
  try{b=await render(card)}catch{if(my===turn)tell('這張圖這支手機畫不出來，請再產生一次。',true);return false}
  if(my!==turn)return true;
  blob=b;const old=url;url=URL.createObjectURL(b);$('out').src=url;$('out').alt='圖卡：'+(card.texts?card.texts.map(t=>t.text.replace(/\*\*/g,'')):[card.title,...(card.body||'').split('\n')]).filter(Boolean).join('，');showNotes();
  if(old)setTimeout(()=>URL.revokeObjectURL(old),2000);
  return true;
}
/* 改字：每一段一格；只有號碼的不列。舊圖卡是大字和小字 */
function fillEditor(){
  const old=!now.texts,parts=old?['title','body']:now.texts.filter(t=>!/^\d$/.test(t.text));
  $('fields').replaceChildren(...parts.map((part,i)=>{
    const box=document.createElement('textarea'),get=()=>old?now[part]:part.text;box.value=get();box.rows=Math.max(1,Math.ceil(box.value.length/20));box.classList.toggle('wide',old||box.value.length>8);
    box.setAttribute('aria-label',old?['大字','小字'][i]:`第 ${i+1} 段字`);
    box.oninput=()=>{const v=box.value.trim()||' ';if(old)now[part]=v;else{const first=part===biggest(now);part.text=v;if(first)now.title=v.replace(/\*\*/g,'')}clearTimeout(et);et=setTimeout(async()=>{await show(now);save();drawPast()},350)};
    return box}));
}
const biggest=card=>card.texts.reduce((a,b)=>b.size>a.size?b:a);
/* 圖下面的說明：看不清楚的字、花費、放不下的內容 */
const source=()=>pics.photo.length+'|'+say.value.trim().length;
function showNotes(){
  $('doubt').hidden=!now.texts?.some(t=>t.text.includes('〔'));$('hint').textContent='也可以長按圖片儲存'+(now.cost?`。這張花了約 US$${now.cost.toFixed(2)}`:'');
  $('left').hidden=!now.left;$('left-text').textContent='沒放進這張的：'+now.left;$('more').hidden=now.from!==source(); // 照片或文字已經換掉就不能接著做
}
function save(){
  const mine=cards.slice(0,12);
  while(!store.set('cards',mine)&&mine.length)mine.pop();
}
async function drawPast(){
  const list=[...cards],nodes=[];
  for(const c of list){const b=document.createElement('button');b.type='button';b.setAttribute('aria-label','打開：'+c.title);
    b.onclick=async()=>{await show(c);fillEditor();$('out').scrollIntoView({block:'center',behavior:'smooth'})};
    const i=new Image();i.alt='';b.append(i);nodes.push(b);
    render(c).then(async x=>{const bm=await createImageBitmap(x),cv=document.createElement('canvas');cv.height=224;cv.width=224*bm.width/bm.height;cv.getContext('2d').drawImage(bm,0,0,cv.width,cv.height);i.src=cv.toDataURL('image/jpeg',.8)}).catch(()=>b.remove())}
  $('past').replaceChildren(...nodes);
  $('pastnote').textContent=list.length?'存在這支手機，最多 12 張。':'還沒有，做好會放在這裡。';
}
/* ---------- 照片是要整理的內容，參考圖只學畫風；都只放記憶體，隨這次請求送給 Claude，不存進手機 ---------- */
const pics={photo:[],ref:[]},MOST={photo:4,ref:1},EDGE={photo:2000,ref:1024};
function drawPics(kind){
  const list=pics[kind];
  $(kind+'-list').replaceChildren(...list.map((data,i)=>{
    const b=document.createElement('button'),im=new Image();b.type='button';im.src='data:image/jpeg;base64,'+data;im.alt='';b.append(im);
    b.setAttribute('aria-label',`拿掉${kind==='ref'?'參考圖':`第 ${i+1} 張照片`}`);b.onclick=()=>{list.splice(i,1);drawPics(kind);$(kind+'-add').focus()};return b}));
  $(kind+'-list').hidden=!list.length;$(kind+'-add').hidden=list.length>=MOST[kind];
  if(kind==='photo')$('photo-add').textContent=list.length?'再加一張':'拍照或選照片';else $('ref-note').textContent=list.length?'會照這張圖的風格畫，不用上面選的':'只學那張圖的畫風，不會讀它的內容';
}
async function shrink(file,edge){
  const src=URL.createObjectURL(file);
  try{
    const im=new Image();im.src=src;await im.decode();
    const k=Math.min(1,edge/Math.max(im.naturalWidth,im.naturalHeight)),cv=document.createElement('canvas');
    cv.width=Math.max(1,Math.round(im.naturalWidth*k));cv.height=Math.max(1,Math.round(im.naturalHeight*k));
    const c=cv.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,cv.width,cv.height);c.drawImage(im,0,0,cv.width,cv.height);
    return cv.toDataURL('image/jpeg',.85).split(',')[1];
  }finally{URL.revokeObjectURL(src)}
}
for(const kind of['photo','ref']){
  $(kind+'-add').onclick=()=>$(kind+'-file').click();
  $(kind+'-file').onchange=async()=>{
    const files=[...$(kind+'-file').files];$(kind+'-file').value='';if(!files.length)return;tell('');
    for(const file of files.slice(0,MOST[kind]-pics[kind].length))try{pics[kind].push(await shrink(file,EDGE[kind]))}catch{tell('這張圖打不開，請換一張照片。',true)}
    if(files.length>MOST[kind]&&kind==='photo')tell(`一次最多 ${MOST.photo} 張照片。`);
    drawPics(kind);
  };
}
let lock=null;
function awake(on){if(on)lock=navigator.wakeLock?.request('screen').catch(()=>null);else{lock?.then(l=>l?.release());lock=null}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&lock)awake(true)});
const bar=(width,seconds)=>{$('prog').style.transition=`width ${seconds}s linear`;$('prog').style.width=width};
async function make(more=''){
  const o={say:say.value.trim(),size:pick('size'),style:pick('style'),photos:pics.photo.length,ref:pics.ref.length>0,more},from=source();
  if(!o.say&&!o.photos){tell('先拍一張照片，或貼上文字。',true);say.focus();return}
  if(PLAN){if(!sample)return}
  else if(!api.state.ok){tell(api.state.busy?'正在解鎖，請稍等一下再按。':api.state.message||'還沒解鎖，請先貼上專屬連結。',true);return}
  stopTalk();tell('');ctl=new AbortController();awake(true);$('busy').hidden=false;$('go').disabled=$('share').disabled=$('edit').disabled=true;
  $('stat').textContent='正在整理重點。要幾分鐘，請讓畫面開著';bar('0',0);requestAnimationFrame(()=>requestAnimationFrame(()=>bar('40%',150)));$('out').scrollIntoView({block:'center',behavior:'smooth'});
  try{
    const text=await(sample?viaPlan:viaKey)(prompt(o),ctl.signal,t=>{if(t.includes('<svg')){$('stat').textContent='正在畫圖…';bar(Math.min(97,40+t.length/400)+'%',.4)}},[...pics.photo,...pics.ref]);
    const card={...parse(text,o),from};if(cost)card.cost=cost;
    if(await show(card)){fillEditor();cards=[card,...cards].slice(0,12);save();drawPast()}
  }catch(e){if(e.name!=='AbortError'){tell(e instanceof Oops?e.message:'這次沒有成功，請再試一次。',true);$('msg').scrollIntoView({block:'center'})}}
  awake(false);$('busy').hidden=true;$('go').disabled=false;$('share').disabled=$('edit').disabled=!now;
}
$('go').onclick=()=>make();$('more').onclick=()=>make(now.left);$('stop').onclick=()=>ctl?.abort();
$('edit').onclick=()=>{const h=$('editor').hidden=!$('editor').hidden;$('edit').textContent=h?'改字':'收起改字';if(!h){fillEditor();const box=[...$('fields').children].find(b=>b.value.includes('〔'));if(box)box.focus();else $('editor').scrollIntoView({block:'nearest',behavior:'smooth'})}};
let downloads=null;
$('share').onclick=async()=>{
  if(!blob)return;const name='圖卡-'+Date.now()+'.jpg',file=new File([blob],name,{type:'image/jpeg'});
  if(downloads){try{await downloads.save({filename:name,data:blob})}catch(e){tell('沒有存成功。可以長按圖片儲存。')}return}
  if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file]})}catch(e){if(e.name!=='AbortError')tell('分享沒有成功。可以長按圖片儲存。')}return}
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
};
function draft(){store.set('draft',{say:say.value,size:pick('size'),style:pick('style')})}
say.addEventListener('input',draft);

/* ---------- 用說的：正式版沿用小老師的收音程式（iPhone 的修正都在那裡） ---------- */
let talking=false,base='',settled='';
function talkUI(on){talking=on;$('mic').classList.toggle('on',on);$('mic').setAttribute('aria-pressed',on);$('mic').setAttribute('aria-label',on?'說完了':'用說的')}
function keyboardMic(){tell('這裡不能直接錄音。請點輸入框，再按手機鍵盤上的麥克風說話。');say.focus()}
function stopTalk(){if(dict&&talking)dict.stop();voice?.stopListening()}
$('mic').onclick=()=>{
  tell('');
  if(voice?.canListen){voice.listen({owner:'card',field:say,onStatus:t=>tell(t.replace('後再送出','，再按「整理成圖卡」').replace('後送出','，再按「整理成圖卡」')),onChange:()=>talkUI(voice.isListening('card'))});return}
  if(!dict){keyboardMic();return}
  if(talking){dict.stop();return}
  base=say.value.trim();settled='';dict.start().catch(e=>{talkUI(false);if(e?.code!=='dismissed')keyboardMic()});
};
const heard=t=>{say.value=[base,t].filter(Boolean).join(' ');draft()};

/* ---------- 設定 ---------- */
$('openset').onclick=()=>$('set').showModal();
$('saveset').onclick=()=>store.set('model',$('model').value);

/* ---------- 入口與切換畫面 ---------- */
let opened=false;
function openCards(){ // 第一次打開圖卡才讀做過的圖卡、載入字型
  opened=true;cards=store.get('cards',[]);if(!Array.isArray(cards))cards=[];
  if(cards.length)show(cards[0]).then(drawPast);else{$('out').src='img/card-sample.jpg';$('out').alt='範例圖卡：拔牙後這樣顧傷口';$('hint').textContent='這張是範例';$('share').disabled=$('edit').disabled=true;drawPast()}
}
function route(){const c=pickView();if(!c)stopTalk();else if(!opened)openCards();document.title=c?'圖卡產生器':'隨身工具箱';scrollTo(0,0)}
addEventListener('hashchange',route);route();

/* ---------- 解鎖：專屬連結只在這裡開一次；LINE 等內建瀏覽器先請使用者改用瀏覽器 ---------- */
if(!PLAN){
  api.lockNotice($('locked'),'',`${TOOLS.filter(t=>t.ai).map(t=>t.short).join('、')}要用專屬連結解鎖一次，其他直接能用。`);api.lockNotice($('cards-locked'));
  /* 離線時不知道有沒有解鎖過，不畫鎖 */
  addEventListener('unlockchange',()=>{if(!api.state.busy)showLocks(!api.state.ok&&['','broken','revoked'].includes(api.state.code))});
  (async()=>{
    await OpenGuide.gate();await api.unlock();
    if(!api.state.ok&&api.returnTo())$('locked').scrollIntoView({block:'nearest'}); // 從 app 過來解鎖的，橫放時也要看到按鈕
    const back=()=>{if(!api.state.ok)return false;const to=api.returnTo();if(to)location.replace(to);else OpenGuide.afterLogin({fresh:api.state.fresh});return true};
    if(!back())addEventListener('unlockchange',function once(){if(back())removeEventListener('unlockchange',once)});
  })();
}

/* ---------- 啟動 ---------- */
const choices=(name,list,first)=>$(name+'s').append(...Object.entries(list).map(([value,one])=>{const l=document.createElement('label'),i=document.createElement('input');Object.assign(i,{type:'radio',name,value,checked:value===first});i.addEventListener('change',draft);l.append(i);if(one.w){const s=document.createElement('s');s.style.aspectRatio=one.w/one.h;l.append(s)}l.append(one.name);return l}));
choices('style',LOOK,'cute');choices('size',SIZE,'tall');
{const d=store.get('draft',null);if(d){say.value=d.say||'';for(const n of['size','style'])document.querySelector(`input[name=${n}][value="${d[n]}"]`)?.click()}}
$('model').value=store.get('model','claude-opus-5-6');if(!$('model').value)$('model').selectedIndex=0;
if(PLAN){
  $('openset').hidden=true;
  const use=n=>window.claude?.use?claude.use(n):Promise.resolve(null);
  const ready=use('sample').then(s=>{sample=s;if(!s)tell('這個畫面現在不能使用 Claude。請用 Claude App 或登入 claude.ai 打開。',true)});
  $('go').onclick=async()=>{$('go').disabled=true;await ready;$('go').disabled=false;if(sample)make()};
  use('downloads').then(d=>{downloads=d;if(!d)$('share').hidden=true});
  use('dictation').then(d=>{dict=d;if(!d)return;
    d.onPartial(({text})=>heard(settled+text));d.onFinal(({text})=>{settled+=text;heard(settled)});d.onState(({state})=>talkUI(state==='listening'))});
}
