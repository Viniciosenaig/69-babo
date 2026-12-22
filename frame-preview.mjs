import {FRAME_LEVELS,levelForPoints,previewScore} from './babo-frame-levels.mjs';
const $=id=>document.getElementById(id);const rows=[];
for(const tier of FRAME_LEVELS){
 const row=document.createElement('article');row.className='level';row.dataset.tier=tier.id;
 const ring=document.createElement('div');ring.className='frame-sample';ring.dataset.frameLevel=tier.id;
 const initial=document.createElement('span');initial.className='frame-core';initial.textContent='69';ring.append(initial);
 const text=document.createElement('div'),name=document.createElement('strong'),sub=document.createElement('small'),points=document.createElement('span');name.textContent=tier.name;sub.textContent=tier.description;points.className='points';points.textContent=tier.min+'+ pts';text.append(name,sub);row.append(ring,text,points);$('levels').append(row);rows.push(row);
}
function update(){const days=Number($('days').value),posts=Number($('posts').value),lives=Number($('lives').value);$('daysOut').textContent=days;$('postsOut').textContent=posts;$('livesOut').textContent=lives;const score=previewScore({activeDays:days,postsPerDay:posts,livesPerDay:lives}),tier=levelForPoints(score);$('sample').dataset.frameLevel=tier.id;$('name').textContent=tier.name;$('score').textContent=score+' pontos · simulação';for(const row of rows)row.classList.toggle('active',row.dataset.tier===tier.id);}
for(const id of ['days','posts','lives'])$(id).addEventListener('input',update);update();