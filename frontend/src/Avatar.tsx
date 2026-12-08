import {createContext,useContext,useEffect,useRef,useState} from 'react';
import './avatar.css';

export const avatarSets=[
 {id:'plant',title:'一起种下希望',items:[['white-plant','小白 · 种树'],['golden-plant','小鸡毛 · 种树']]},
 {id:'run',title:'在森林里撒欢',items:[['white-run','小白 · 奔跑'],['golden-run','小鸡毛 · 奔跑']]},
 {id:'winter',title:'冬日也有陪伴',items:[['white-winter','小白 · 冬日'],['golden-winter','小鸡毛 · 冬日']]},
];
export const avatarIds=['default',...avatarSets.flatMap(s=>s.items.map(i=>i[0]))];
export const avatarName=(id:string)=>avatarSets.flatMap(s=>s.items).find(i=>i[0]===id)?.[1]||'默认森林小伙伴';
export const AvatarContext=createContext({mine:'default',partner:'default',mineAnimated:true,partnerAnimated:true});
export function Avatar({me=false,id,className=''}:{me?:boolean;id?:string;className?:string}){
 const context=useContext(AvatarContext),value=id??(me?context.mine:context.partner),valid=avatarIds.includes(value)?value:'default';
 const resolved=valid==='default'?(me?'white-plant':'golden-plant'):valid,kind=resolved.split('-')[1],canvas=useRef<HTMLCanvasElement>(null),[ready,setReady]=useState('');
 useEffect(()=>{
  const node=canvas.current,ctx=node?.getContext('2d');if(!node||!ctx)return;
  const image=new Image();let stopped=false,handle=0,previous=-1;
  image.onload=()=>{if(stopped)return;const size=image.height;if(image.width!==size*6)return;
   const delays=kind==='run'?[120,100,100,120,100,100]:kind==='plant'?[400,180,180,220,180,400]:[180,140,180,140,180,140],total=delays.reduce((a,b)=>a+b,0),start=performance.now();
   function draw(now:number){if(stopped)return;let time=(now-start)%total,frame=0;while(frame<5&&time>=delays[frame]){time-=delays[frame];frame++;}if(frame!==previous){ctx!.drawImage(image,frame*size,0,size,size,0,0,256,256);previous=frame;setReady(resolved);}handle=requestAnimationFrame(draw);}
   draw(start);
  };
  image.src=`/assets/design/avatars/${resolved}-frames-v1.webp`;
  return()=>{stopped=true;cancelAnimationFrame(handle);image.onload=null;};
 },[resolved,kind]);
 return <span className={`avatar living-avatar ${className}`} data-avatar={valid} data-motion="on" data-render={ready===resolved?'canvas-frames':'loading'} data-scene={kind} role="img" aria-label={avatarName(resolved)}>
  <span className="avatar-art"><img draggable={false} src={`/assets/design/avatars/${resolved}-action-v1.webp`} alt=""/><canvas ref={canvas} width={256} height={256} aria-hidden="true" style={{opacity:ready===resolved?1:0}}/></span>
 </span>;
}
