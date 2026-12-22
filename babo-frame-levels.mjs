// Proposed, deterministic creator productivity ladder. A daily summary must originate
// from moderated/verified server activity; this module is for UI tests, not permissions.
export const FRAME_LEVELS=Object.freeze([
 Object.freeze({id:'essential',name:'Essencial',min:0,description:'Prata rosada · início'}),
 Object.freeze({id:'rising',name:'Ascensão',min:20,description:'Rosa e violeta'}),
 Object.freeze({id:'highlight',name:'Destaque',min:50,description:'Azul cristal'}),
 Object.freeze({id:'elite',name:'Elite',min:100,description:'Ouro luminoso'}),
 Object.freeze({id:'icon',name:'Ícone BABO',min:200,description:'Cristal iridescente e ouro'})
]);
const count=(value,cap)=>Number.isSafeInteger(value)&&value>=0?Math.min(value,cap):0;
export function dailyPoints({approvedPosts=0,validLives=0}={}){
 const posts=count(approvedPosts,3),lives=count(validLives,2);
 return posts*2+lives*5;
}
export function levelForPoints(points){
 const p=Number.isSafeInteger(points)&&points>=0?points:0;
 return [...FRAME_LEVELS].reverse().find(level=>p>=level.min);
}
export function previewScore({activeDays,postsPerDay,livesPerDay}={}){
 return count(activeDays,30)*dailyPoints({approvedPosts:postsPerDay,validLives:livesPerDay});
}
