import {useCallback,useEffect,useRef,useState} from 'react';
import {treeForMinutes} from '../../worker/plants.js';
export {treeForMinutes};
export const plants=[['oak','晴空橡树','宽阔的树冠，接住每一份认真'],['pine','山间青松','安静而坚定，四季常青'],['sakura','晚风樱花','把值得记住的时刻种成花'],['ginkgo','金叶银杏','收藏认真生活的光'],['maple','秋日枫树','给努力一点暖意'],['birch','晨光白桦','轻盈明亮，慢慢生长'],['osmanthus','暖香桂花','把温柔藏进细碎的金花'],['crabapple','春信海棠','为日常留一点温柔'],['daisy','晴野雏菊','小小专注也会开花'],['sunflower','向阳花束','迎着光，完成眼前的小目标'],['hydrangea','蓝调绣球','把心情慢慢理顺'],['lavender','暮色薰衣草','留一段安静的时间']];
export type Prefs={minutes:number;tree:string;mode:'countdown'|'stopwatch';goalType:string;customGoal:string;fontLarge:boolean;avatar?:string;avatarAnimated?:boolean};
export const defaults:Prefs={minutes:25,tree:treeForMinutes(25),mode:'countdown',goalType:'学习',customGoal:'',fontLarge:false};
export type Tree={id:string;tree:string;minutes:number;quick:boolean;goal:string;grower:string;isMe:boolean;startedAt:number;endsAt:number;finishedAt:number|null;status:'growing'|'completed'|'abandoned';mode:'countdown'|'stopwatch'};
export type Snapshot={ok:true;serverNow:number;me:{name:string;account:string|null;preferences:Partial<Prefs>;iphoneAutomation:number|null;totals?:{trees:number;minutes:number;todayMinutes:number}};forest:{id:string;totals:{trees:number;minutes:number};members:{name:string;isMe:boolean;lastSeen:number;avatar?:string;avatarAnimated?:boolean;active:Tree|null}[];trees:Tree[]};active:Tree|null;records:Tree[];legacyRecords:any[];notifications:{id:string;body:string;created_at:number;read_at:number|null}[]};
export type ApiResult=Partial<Snapshot>&{ok:boolean;error?:string;serverNow:number;trees?:Tree[];more?:boolean;invitation?:{token?:string;members?:string[];from?:string;expiresAt:number;alreadyJoined?:boolean};automation?:{token:string;expiresAt:number}};
export const chinaStamp=(time:number)=>new Date(time+8*3600000).toISOString().slice(0,10);
export function weekStart(time:number){const date=new Date(chinaStamp(time)+'T00:00:00Z');date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);return date.toISOString().slice(0,10);}
export function shiftDay(stamp:string,days:number){return new Date(Date.parse(stamp+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);}
export function dateText(time:number,withYear=false){return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',...(withYear?{year:'numeric' as const}:{}),month:'long',day:'numeric'}).format(time);}
export function timeText(time:number){return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false}).format(time);}
export function duration(t:Tree){if(t.quick)return '10秒体验 · 不计分钟';if(t.mode==='stopwatch'&&t.finishedAt){const s=Math.max(0,Math.floor((t.finishedAt-t.startedAt)/1000));return `${Math.floor(s/60)}分${s%60}秒`;}return `${t.minutes}分钟`;}
export function normalize(p:Partial<Prefs>):Prefs{const minutes=Number.isInteger(p.minutes)&&p.minutes!>=1&&p.minutes!<=180?p.minutes!:defaults.minutes;return {...defaults,...p,mode:p.mode==='stopwatch'?'stopwatch':'countdown',tree:treeForMinutes(minutes),minutes,goalType:['学习','运动','休息','阅读','自定义'].includes(p.goalType||'')?p.goalType!:'学习',customGoal:typeof p.customGoal==='string'?p.customGoal:'',fontLarge:p.fontLarge===true};}
export function useForest(notify:(s:string)=>void){
 const [data,setData]=useState<Snapshot|null>(null),[healthy,setHealthy]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0);
 const dataRef=useRef(data),inflight=useRef<Promise<ApiResult>|null>(null),writing=useRef(false),mounted=useRef(true),generation=useRef(0),noteRef=useRef(notify);noteRef.current=notify;
 const request=useCallback(async(action:string,payload:Record<string,unknown>={}):Promise<ApiResult>=>{
  const current=generation.current,start=Date.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);let rejected=false;
  try{const r=await window.fetch('/api',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...payload}),signal:controller.signal,cache:'no-store'});if(!r.headers.get('Content-Type')?.includes('application/json'))throw Error('服务返回异常，请重试同步。');const next:ApiResult=await r.json();if(!next.ok){rejected=true;throw Error(next.error||'同步失败，请重试。');}if(!mounted.current||current!==generation.current)return next;
   if(Number.isFinite(next.serverNow))setOffset(next.serverNow-(start+Date.now())/2);
   if(next.forest){const snapshot=next as Snapshot,previous=dataRef.current;
    if(previous?.active&&!snapshot.active&&snapshot.records.find(t=>t.id===previous.active!.id)?.status==='completed')noteRef.current('专注完成，森林又多了一株植物。');
    if(previous){const fresh=snapshot.notifications.find(n=>!n.read_at&&!previous.notifications.some(old=>old.id===n.id));if(fresh)noteRef.current(fresh.body);}
    dataRef.current=snapshot;setData(snapshot);setHealthy(true);setError('');
   }return next;
  }catch(e){const message=e instanceof Error?(e.name==='AbortError'?'连接超时，操作可能已生效，请先同步确认。':e.message):'连接失败，请检查网络。';if(!rejected&&mounted.current&&current===generation.current){setHealthy(false);setError(message);}throw Error(message);}finally{clearTimeout(timer);}
 },[]);
 const sync=useCallback(async()=>{if(writing.current)return;if(inflight.current)return inflight.current;const p=request('snapshot');inflight.current=p;try{return await p;}catch{return;}finally{inflight.current=null;}},[request]);
 const mutate=useCallback(async(action:string,payload:Record<string,unknown>={})=>{if(writing.current)return null;writing.current=true;setBusy(true);try{await inflight.current?.catch(()=>{});if(action.startsWith('account_'))generation.current++;return await request(action,payload);}catch(e){noteRef.current((e as Error).message);throw e;}finally{writing.current=false;if(mounted.current)setBusy(false);}},[request]);
 useEffect(()=>{mounted.current=true;void sync();let timer:ReturnType<typeof setTimeout>;let stopped=false;function poll(){timer=setTimeout(async()=>{if(!document.hidden)await sync();if(!stopped)poll();},dataRef.current?.forest.members.some(m=>m.active)?4000:12000);}poll();const resume=()=>{if(!document.hidden)void sync();},offline=()=>{setHealthy(false);setError('当前离线。计时继续显示，联网后确认记录；离线不等于退出。');};document.addEventListener('visibilitychange',resume);window.addEventListener('focus',resume);window.addEventListener('online',resume);window.addEventListener('offline',offline);return()=>{stopped=true;mounted.current=false;clearTimeout(timer);document.removeEventListener('visibilitychange',resume);window.removeEventListener('focus',resume);window.removeEventListener('online',resume);window.removeEventListener('offline',offline);};},[sync]);
 return {data,healthy,error,busy,offset,request,mutate,sync};
}
