/** A cancelable countdown using elapsed time, never trusting a delayed tick as consent. */
export function createStudioCountdown({now=()=>performance.now(),schedule=setTimeout,unschedule=clearTimeout}={}){
 let active=null;
 function cancel(){if(active)active.finish(false);}
 function start({onTick,valid=()=>true}){
  cancel();
  return new Promise(resolve=>{
   const deadline=now()+5000;let timer=null,last=null;
   const task={finish(ok){if(active!==task)return;active=null;if(timer!==null)unschedule(timer);resolve(ok);}};
   active=task;
   function tick(){
    if(active!==task)return;
    if(!valid()){task.finish(false);return;}
    const ms=deadline-now(),remaining=Math.ceil(ms/1000);
    if(remaining<=0){task.finish(true);return;}
    if(remaining!==last){last=remaining;onTick(remaining);}
    timer=schedule(tick,Math.max(1,ms-(remaining-1)*1000));
   }
   tick();
  });
 }
 return {start,cancel,get active(){return active!==null;}};
}

