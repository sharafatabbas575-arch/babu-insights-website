(function(){
"use strict";
function $(s){return document.querySelector(s)}
var canvas=$("#game"),ctx=canvas.getContext("2d");
var VW=960,VH=540,COLS=120,ROWS=68,CELL=16;
var WORLD_W=COLS*CELL,WORLD_H=ROWS*CELL;
var grid=[],stars=[],spikes=[],enemies=[],particles=[],bgImage=null,levelName="";
var player=null,camera={x:0,y:0},keys={},running=false,finished=false;
var lives=3,starCount=0,startTime=0,elapsed=0,soundOn=true,audioCtx=null;
var best=parseInt(localStorage.getItem("photoquest.best")||"0",10);
$("#hud-best").textContent=best;

function beep(freq,dur,type,vol){
  if(!soundOn)return;
  try{
    audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();
    var o=audioCtx.createOscillator(),g=audioCtx.createGain();
    o.type=type||"square";o.frequency.value=freq;
    g.gain.setValueAtTime(vol||0.06,audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001,audioCtx.currentTime+(dur||0.15));
    o.connect(g);g.connect(audioCtx.destination);
    o.start();o.stop(audioCtx.currentTime+(dur||0.15));
  }catch(e){}
}
function jingle(notes){notes.forEach(function(n,i){setTimeout(function(){beep(n,0.18,"triangle",0.09)},i*110)})}

/* ---------- Level generation from any image/canvas ---------- */
function buildLevel(source,name){
  levelName=name;
  var sample=document.createElement("canvas");sample.width=COLS;sample.height=ROWS;
  var sctx=sample.getContext("2d");
  /* cover-fit source into grid */
  var sw=source.width,sh=source.height,scale=Math.max(COLS/sw,ROWS/sh);
  var dw=sw*scale,dh=sh*scale;
  sctx.drawImage(source,(COLS-dw)/2,(ROWS-dh)/2,dw,dh);
  var data=sctx.getImageData(0,0,COLS,ROWS).data;
  var lum=[];
  for(var i=0;i<COLS*ROWS;i++){
    lum.push(0.299*data[i*4]+0.587*data[i*4+1]+0.114*data[i*4+2]);
  }
  /* adaptive threshold: darkest 38% become solid */
  var sorted=lum.slice().sort(function(a,b){return a-b});
  var threshold=sorted[Math.floor(sorted.length*0.38)];
  grid=[];
  for(var y=0;y<ROWS;y++){
    grid.push([]);
    for(var x=0;x<COLS;x++)grid[y].push(lum[y*COLS+x]<threshold?1:0);
  }
  /* smooth: remove isolated pixels, fill isolated holes */
  for(var pass=0;pass<2;pass++){
    var copy=grid.map(function(r){return r.slice()});
    for(var y2=1;y2<ROWS-1;y2++)for(var x2=1;x2<COLS-1;x2++){
      var n=copy[y2-1][x2]+copy[y2+1][x2]+copy[y2][x2-1]+copy[y2][x2+1];
      if(copy[y2][x2]&&n===0)grid[y2][x2]=0;
      if(!copy[y2][x2]&&n>=3)grid[y2][x2]=1;
    }
  }
  /* floor + spawn & goal platforms */
  for(var fx=0;fx<COLS;fx++){grid[ROWS-1][fx]=1;grid[ROWS-2][fx]=1}
  function platform(px,py,w){
    for(var i2=0;i2<w;i2++)if(grid[py]&&grid[py][px+i2]!==undefined)grid[py][px+i2]=1;
    for(var j=1;j<=4;j++)for(var k=0;k<w;k++)
      if(grid[py-j]&&grid[py-j][px+k]!==undefined)grid[py-j][px+k]=0;
  }
  platform(2,ROWS-8,9);
  platform(COLS-12,ROWS-8,10);
  /* background = the photo itself, softened */
  bgImage=document.createElement("canvas");bgImage.width=WORLD_W;bgImage.height=WORLD_H;
  var bctx=bgImage.getContext("2d");
  var bs=Math.max(WORLD_W/sw,WORLD_H/sh);
  bctx.filter="brightness(0.55) saturate(1.25)";
  bctx.drawImage(source,(WORLD_W-sw*bs)/2,(WORLD_H-sh*bs)/2,sw*bs,sh*bs);
  bctx.filter="none";
  placeItems();
  resetPlayer(true);
  lives=3;starCount=0;elapsed=0;startTime=performance.now();finished=false;running=true;
  $("#menu").style.display="none";
  $("#end-screen").classList.add("hidden");
  updateHud();
  jingle([523,659,784]);
}
function isSolid(cx,cy){
  if(cx<0||cx>=COLS)return true;
  if(cy<0)return false;
  if(cy>=ROWS)return true;
  return grid[cy][cx]===1;
}
function placeItems(){
  stars=[];spikes=[];enemies=[];
  var spots=[];
  for(var y=4;y<ROWS-3;y++)for(var x=4;x<COLS-4;x++){
    if(!grid[y][x]&&grid[y+1][x]&&!grid[y-1][x])spots.push({x:x,y:y});
  }
  shuffle(spots);
  var used={};
  function take(minGap){
    for(var i=0;i<spots.length;i++){
      var s=spots[i],key=Math.floor(s.x/minGap)+":"+Math.floor(s.y/minGap);
      if(!used[key]){used[key]=1;spots.splice(i,1);return s}
    }
    return null;
  }
  for(var i=0;i<14;i++){var s=take(7);if(s)stars.push({x:s.x*CELL+8,y:s.y*CELL-6,taken:false,phase:Math.random()*6})}
  for(var j=0;j<9;j++){var sp=take(9);if(sp&&sp.x>16&&sp.x<COLS-18)spikes.push({x:sp.x*CELL,y:(sp.y+1)*CELL})}
  for(var k=0;k<6;k++){
    var e=take(12);
    if(e&&e.x>18&&e.x<COLS-20)
      enemies.push({x:e.x*CELL,y:e.y*CELL-14,w:26,h:26,vx:(Math.random()<0.5?-1:1)*0.7,dead:false,phase:Math.random()*6});
  }
}
function shuffle(a){for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));var t=a[i];a[i]=a[j];a[j]=t}}
function resetPlayer(full){
  player={x:5*CELL,y:(ROWS-13)*CELL,w:26,h:34,vx:0,vy:0,onGround:false,face:1,invuln:0,walk:0};
  camera.x=0;camera.y=Math.max(0,WORLD_H-VH);
  if(full)particles=[];
}
var goal={x:(COLS-7)*CELL,y:(ROWS-8)*CELL};

/* ---------- Demo scenes ---------- */
function demoScene(kind){
  var c=document.createElement("canvas");c.width=960;c.height=540;
  var g=c.getContext("2d");
  if(kind==="mountain"){
    var grad=g.createLinearGradient(0,0,0,540);
    grad.addColorStop(0,"#aee3ff");grad.addColorStop(0.6,"#e8f7ff");grad.addColorStop(1,"#ffffff");
    g.fillStyle=grad;g.fillRect(0,0,960,540);
    g.fillStyle="#ffe27a";g.beginPath();g.arc(800,90,52,0,7);g.fill();
    function mountain(x,h,w,col){g.fillStyle=col;g.beginPath();g.moveTo(x-w/2,540);
      g.lineTo(x,540-h);g.lineTo(x+w/2,540);g.closePath();g.fill();
      g.fillStyle="#fff";g.beginPath();g.moveTo(x-34,540-h+64);g.lineTo(x,540-h);
      g.lineTo(x+34,540-h+64);g.lineTo(x+12,540-h+48);g.lineTo(x-8,540-h+62);g.closePath();g.fill()}
    mountain(180,340,460,"#5b7fa6");mountain(500,430,560,"#3d5a80");mountain(820,320,440,"#6b8cae");
    g.fillStyle="#2e4a3a";
    for(var i=0;i<26;i++){var tx=Math.random()*960,ty=470+Math.random()*60;
      g.beginPath();g.moveTo(tx,ty-52);g.lineTo(tx-16,ty);g.lineTo(tx+16,ty);g.closePath();g.fill()}
  }else if(kind==="city"){
    var grad2=g.createLinearGradient(0,0,0,540);
    grad2.addColorStop(0,"#2b1055");grad2.addColorStop(0.55,"#7597de");grad2.addColorStop(1,"#ff9a8b");
    g.fillStyle=grad2;g.fillRect(0,0,960,540);
    g.fillStyle="#ffd166";g.beginPath();g.arc(480,330,64,0,7);g.fill();
    var x=0;
    while(x<960){
      var bw=60+Math.random()*90,bh=170+Math.random()*300;
      g.fillStyle=["#1a1a40","#23235c","#141432"][Math.floor(Math.random()*3)];
      g.fillRect(x,540-bh,bw,bh);
      g.fillStyle="#ffe98a";
      for(var wy=540-bh+16;wy<520;wy+=26)for(var wx=x+10;wx<x+bw-12;wx+=22)
        if(Math.random()<0.55)g.fillRect(wx,wy,10,13);
      x+=bw+6;
    }
  }else if(kind==="space"){
    g.fillStyle="#050514";g.fillRect(0,0,960,540);
    for(var i2=0;i2<260;i2++){g.fillStyle="rgba(255,255,255,"+(0.3+Math.random()*0.7)+")";
      g.beginPath();g.arc(Math.random()*960,Math.random()*540,Math.random()*2+0.4,0,7);g.fill()}
    function planet(px,py,r,c1,c2){var pg=g.createRadialGradient(px-r*0.4,py-r*0.4,r*0.1,px,py,r);
      pg.addColorStop(0,c1);pg.addColorStop(1,c2);g.fillStyle=pg;
      g.beginPath();g.arc(px,py,r,0,7);g.fill()}
    planet(210,150,86,"#ffb3d9","#8b2a6b");
    planet(760,120,58,"#a3f7ff","#1d5f8a");
    planet(560,400,120,"#ffe3a3","#b96a1e");
    g.strokeStyle="rgba(255,209,102,0.85)";g.lineWidth=13;
    g.beginPath();g.ellipse(560,400,190,42,-0.28,0,7);g.stroke();
    g.fillStyle="#3a3a6e";g.beginPath();g.ellipse(480,585,620,110,0,0,7);g.fill();
  }else{
    var hues=[Math.random()*360,Math.random()*360,Math.random()*360];
    var grad3=g.createLinearGradient(0,0,960,540);
    grad3.addColorStop(0,"hsl("+hues[0]+",85%,82%)");
    grad3.addColorStop(1,"hsl("+hues[1]+",85%,88%)");
    g.fillStyle=grad3;g.fillRect(0,0,960,540);
    for(var i3=0;i3<34;i3++){
      g.fillStyle="hsl("+hues[i3%3]+",75%,"+(22+Math.random()*26)+"%)";
      var rx=Math.random()*960,ry=120+Math.random()*420,rr=26+Math.random()*95;
      if(Math.random()<0.5){g.beginPath();g.arc(rx,ry,rr,0,7);g.fill()}
      else g.fillRect(rx-rr,ry-rr*0.6,rr*2,rr*1.2);
    }
  }
  return c;
}

/* ---------- Physics ---------- */
function rectHitsSolid(x,y,w,h){
  var x0=Math.floor(x/CELL),x1=Math.floor((x+w-1)/CELL);
  var y0=Math.floor(y/CELL),y1=Math.floor((y+h-1)/CELL);
  for(var cy=y0;cy<=y1;cy++)for(var cx=x0;cx<=x1;cx++)
    if(isSolid(cx,cy))return true;
  return false;
}
function step(){
  if(!running||finished||!player)return;
  var speed=3.6;
  if(keys.left){player.vx=-speed;player.face=-1}
  else if(keys.right){player.vx=speed;player.face=1}
  else player.vx*=0.7;
  if(keys.jump&&player.onGround){
    player.vy=-12.4;player.onGround=false;beep(320,0.12,"square",0.05);
    burst(player.x+13,player.y+player.h,7,"#b9aef0");
  }
  player.vy=Math.min(player.vy+0.55,15);
  /* horizontal */
  player.x+=player.vx;
  if(rectHitsSolid(player.x,player.y,player.w,player.h)){
    if(player.vx>0)player.x=Math.floor((player.x+player.w)/CELL)*CELL-player.w-0.01;
    else if(player.vx<0)player.x=(Math.floor(player.x/CELL)+1)*CELL+0.01;
    player.vx=0;
  }
  /* vertical */
  player.y+=player.vy;
  player.onGround=false;
  if(rectHitsSolid(player.x,player.y,player.w,player.h)){
    if(player.vy>0){
      player.y=Math.floor((player.y+player.h)/CELL)*CELL-player.h-0.01;
      player.onGround=true;
    }else if(player.vy<0){
      player.y=(Math.floor(player.y/CELL)+1)*CELL+0.01;
    }
    player.vy=0;
  }
  if(Math.abs(player.vx)>0.4&&player.onGround)player.walk+=0.28;
  if(player.invuln>0)player.invuln--;
  if(player.y>WORLD_H-40)hurt(true);
  /* stars */
  stars.forEach(function(s){
    if(s.taken)return;
    if(Math.hypot(player.x+13-s.x,player.y+17-s.y)<34){
      s.taken=true;starCount++;beep(880,0.14,"triangle",0.08);
      setTimeout(function(){beep(1320,0.16,"triangle",0.08)},70);
      burst(s.x,s.y,16,"#ffd166");updateHud();
    }
  });
  /* spikes */
  spikes.forEach(function(sp){
    if(player.x+player.w>sp.x+3&&player.x<sp.x+CELL-3&&
       player.y+player.h>sp.y-9&&player.y+player.h<sp.y+8)hurt(false);
  });
  /* enemies */
  enemies.forEach(function(en){
    if(en.dead)return;
    en.x+=en.vx;
    var aheadX=en.vx>0?en.x+en.w+3:en.x-3;
    if(isSolid(Math.floor(aheadX/CELL),Math.floor((en.y+12)/CELL))||
       !isSolid(Math.floor(aheadX/CELL),Math.floor((en.y+en.h+6)/CELL)))en.vx*=-1;
    if(player.x+player.w>en.x&&player.x<en.x+en.w&&
       player.y+player.h>en.y&&player.y<en.y+en.h){
      if(player.vy>1.5&&player.y+player.h-en.y<20){
        en.dead=true;player.vy=-9;beep(520,0.14,"square",0.07);
        burst(en.x+13,en.y+13,18,"#ff4da6");
      }else hurt(false);
    }
  });
  /* goal */
  if(player.x+player.w>goal.x&&player.x<goal.x+30&&player.y+player.h>goal.y-120)win();
  /* camera */
  camera.x+=((player.x+13-VW/2)-camera.x)*0.09;
  camera.y+=((player.y+17-VH/2)-camera.y)*0.09;
  camera.x=Math.max(0,Math.min(WORLD_W-VW,camera.x));
  camera.y=Math.max(0,Math.min(WORLD_H-VH,camera.y));
  elapsed=(performance.now()-startTime)/1000;
  $("#hud-time").textContent=fmtTime(elapsed);
  particles=particles.filter(function(p){
    p.x+=p.vx;p.y+=p.vy;p.vy+=0.16;p.life--;return p.life>0;
  });
}
function hurt(fell){
  if(player.invuln>0&&!fell)return;
  lives--;beep(150,0.3,"sawtooth",0.09);
  burst(player.x+13,player.y+17,20,"#ff5555");
  updateHud();
  if(lives<=0){gameOver();return}
  resetPlayer(false);player.invuln=90;
}
function score(){
  var timeBonus=Math.max(0,600-Math.floor(elapsed)*4);
  return starCount*150+lives*200+timeBonus;
}
function win(){
  finished=true;running=false;
  var sc=score();
  if(sc>best){best=sc;localStorage.setItem("photoquest.best",String(best));$("#hud-best").textContent=best}
  jingle([523,659,784,1047,1319]);
  for(var i=0;i<5;i++)burst(goal.x+15,goal.y-60-i*22,26,["#ffd166","#ff4da6","#22d3ee","#8b5cf6","#7CFC9A"][i]);
  showEnd(true,sc);
}
function gameOver(){
  finished=true;running=false;jingle([392,330,262,196]);
  showEnd(false,starCount*150);
}
function showEnd(won,sc){
  $("#end-emoji").textContent=won?"🏆🎉":"💀";
  $("#end-title").textContent=won?"Level Complete!":"Game Over!";
  $("#end-text").textContent=won
    ?"Wah bhai wah! Tum ne apni photo wala level paar kar liya! 🥳"
    :"Koi baat nahi, ek aur try karo — ya nayi photo se naya level banao!";
  $("#end-score").innerHTML="⭐ Stars: <b>"+starCount+"/"+stars.length+"</b><br>"
    +"⏱ Time: <b>"+fmtTime(elapsed)+"</b> &nbsp; ❤️ Lives: <b>"+Math.max(0,lives)+"</b><br>"
    +"🏆 Score: <b>"+sc+"</b> &nbsp; Best: <b>"+best+"</b>";
  setTimeout(function(){$("#end-screen").classList.remove("hidden")},won?700:350);
}
function fmtTime(s){
  s=Math.floor(s);return Math.floor(s/60)+":"+("0"+(s%60)).slice(-2);
}
function updateHud(){
  $("#hud-stars").textContent=starCount+"/"+stars.length;
  $("#hud-lives").textContent=Math.max(0,lives);
}
function burst(x,y,n,color){
  for(var i=0;i<n;i++)particles.push({
    x:x,y:y,vx:(Math.random()-0.5)*6,vy:-Math.random()*5-1,
    life:34+Math.random()*26,color:color,r:2+Math.random()*3.4});
}

/* ---------- Rendering ---------- */
function draw(){
  ctx.clearRect(0,0,VW,VH);
  if(!bgImage){
    var g=ctx.createLinearGradient(0,0,0,VH);
    g.addColorStop(0,"#1d0f4d");g.addColorStop(1,"#3b1470");
    ctx.fillStyle=g;ctx.fillRect(0,0,VW,VH);
    for(var i=0;i<90;i++){
      ctx.fillStyle="rgba(255,255,255,"+(0.25+((i*37)%70)/100)+")";
      ctx.beginPath();ctx.arc((i*173)%VW,(i*97)%VH,1.6,0,7);ctx.fill();
    }
    return;
  }
  ctx.save();
  ctx.translate(-Math.round(camera.x),-Math.round(camera.y));
  ctx.drawImage(bgImage,0,0);
  /* solid tiles as glowing crystal blocks */
  var x0=Math.max(0,Math.floor(camera.x/CELL)),x1=Math.min(COLS-1,Math.ceil((camera.x+VW)/CELL));
  var y0=Math.max(0,Math.floor(camera.y/CELL)),y1=Math.min(ROWS-1,Math.ceil((camera.y+VH)/CELL));
  for(var y=y0;y<=y1;y++)for(var x=x0;x<=x1;x++){
    if(!grid[y][x])continue;
    var px=x*CELL,py=y*CELL;
    var exposed=!isSolid(x,y-1);
    ctx.fillStyle=exposed?"rgba(64,40,150,0.92)":"rgba(38,24,96,0.92)";
    ctx.fillRect(px,py,CELL,CELL);
    if(exposed){
      ctx.fillStyle="#22d3ee";ctx.fillRect(px,py,CELL,3.4);
      ctx.fillStyle="rgba(255,255,255,0.75)";ctx.fillRect(px,py,CELL,1.2);
    }
    ctx.strokeStyle="rgba(139,92,246,0.35)";ctx.lineWidth=0.6;
    ctx.strokeRect(px+0.3,py+0.3,CELL-0.6,CELL-0.6);
  }
  /* spikes */
  ctx.fillStyle="#e8e8f2";
  spikes.forEach(function(sp){
    for(var s=0;s<3;s++){
      ctx.beginPath();
      ctx.moveTo(sp.x+s*5.4,sp.y);ctx.lineTo(sp.x+s*5.4+2.7,sp.y-12);
      ctx.lineTo(sp.x+s*5.4+5.4,sp.y);ctx.closePath();ctx.fill();
    }
  });
  /* stars */
  var t=performance.now()/320;
  stars.forEach(function(s){
    if(s.taken)return;
    var bobY=s.y+Math.sin(t+s.phase)*4;
    ctx.save();ctx.translate(s.x,bobY);ctx.rotate(Math.sin(t*0.7+s.phase)*0.35);
    ctx.shadowColor="#ffd166";ctx.shadowBlur=16;
    ctx.fillStyle="#ffd166";ctx.font="24px serif";ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillText("★",0,0);ctx.restore();
  });
  /* goal flag */
  ctx.strokeStyle="#fff";ctx.lineWidth=4;
  ctx.beginPath();ctx.moveTo(goal.x+8,goal.y);ctx.lineTo(goal.x+8,goal.y-118);ctx.stroke();
  var wave=Math.sin(performance.now()/160)*5;
  ctx.fillStyle="#ff4da6";
  ctx.beginPath();ctx.moveTo(goal.x+8,goal.y-118);
  ctx.quadraticCurveTo(goal.x+38,goal.y-110+wave,goal.x+64,goal.y-100);
  ctx.quadraticCurveTo(goal.x+38,goal.y-90+wave,goal.x+8,goal.y-82);
  ctx.closePath();ctx.fill();
  ctx.font="26px serif";ctx.fillText("🏆",goal.x+16,goal.y-128);
  /* enemies */
  enemies.forEach(function(en){
    if(en.dead)return;
    var squash=1+Math.sin(performance.now()/140+en.phase)*0.12;
    ctx.save();ctx.translate(en.x+13,en.y+26);ctx.scale(2-squash,squash);
    ctx.fillStyle="#ff4da6";
    ctx.beginPath();ctx.arc(0,-12,14,Math.PI,0);ctx.lineTo(14,0);
    for(var w=0;w<4;w++)ctx.lineTo(14-(w*2+1)*3.5,-4),ctx.lineTo(14-(w*2+2)*3.5,0);
    ctx.closePath();ctx.fill();
    ctx.fillStyle="#fff";
    ctx.beginPath();ctx.arc(-5,-15,4.4,0,7);ctx.arc(5,-15,4.4,0,7);ctx.fill();
    ctx.fillStyle="#1a0533";
    var look=en.vx>0?1.6:-1.6;
    ctx.beginPath();ctx.arc(-5+look,-15,2.1,0,7);ctx.arc(5+look,-15,2.1,0,7);ctx.fill();
    ctx.restore();
  });
  /* player: little robot hero */
  if(player&&!(player.invuln>0&&Math.floor(performance.now()/90)%2===0)){
    var p=player,legSwing=p.onGround?Math.sin(p.walk)*7:5;
    ctx.save();ctx.translate(p.x+13,p.y+17);ctx.scale(p.face,1);
    ctx.fillStyle="#ffd166";
    ctx.fillRect(-8+legSwing*0.5,10,6,8);ctx.fillRect(2-legSwing*0.5,10,6,8);
    var bodyGrad=ctx.createLinearGradient(0,-16,0,14);
    bodyGrad.addColorStop(0,"#22d3ee");bodyGrad.addColorStop(1,"#2563eb");
    ctx.fillStyle=bodyGrad;
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(-12,-8,24,21,7);else ctx.rect(-12,-8,24,21);
    ctx.fill();
    ctx.fillStyle="#ff4da6";ctx.fillRect(-12,2,24,5);
    ctx.fillStyle="#e0f7ff";
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(-11,-24,22,18,8);else ctx.rect(-11,-24,22,18);
    ctx.fill();
    ctx.fillStyle="#12224d";
    ctx.beginPath();ctx.arc(3,-15,3.4,0,7);ctx.fill();
    ctx.fillStyle="#fff";ctx.beginPath();ctx.arc(4.2,-16.2,1.2,0,7);ctx.fill();
    ctx.strokeStyle="#12224d";ctx.lineWidth=1.8;
    ctx.beginPath();ctx.arc(3,-10,4.4,0.15*Math.PI,0.8*Math.PI);ctx.stroke();
    ctx.strokeStyle="#ffd166";ctx.lineWidth=2.6;
    ctx.beginPath();ctx.moveTo(0,-24);ctx.lineTo(0,-31);ctx.stroke();
    ctx.fillStyle="#ffd166";ctx.shadowColor="#ffd166";ctx.shadowBlur=10;
    ctx.beginPath();ctx.arc(0,-33,3.6,0,7);ctx.fill();
    ctx.restore();
  }
  /* particles */
  particles.forEach(function(pt){
    ctx.globalAlpha=Math.max(0,pt.life/46);
    ctx.fillStyle=pt.color;
    ctx.beginPath();ctx.arc(pt.x,pt.y,pt.r,0,7);ctx.fill();
  });
  ctx.globalAlpha=1;
  ctx.restore();
  /* level name */
  if(levelName&&running){
    ctx.fillStyle="rgba(8,4,28,0.55)";
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(14,12,ctx.measureText(levelName).width+120,34,17);
    else ctx.rect(14,12,300,34);
    ctx.fill();
    ctx.fillStyle="#fff";ctx.font="bold 16px system-ui";ctx.textAlign="left";
    ctx.fillText("🎮 "+levelName,28,34);
  }
}
function loop(){
  step();draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/* ---------- Input ---------- */
var KEYMAP={ArrowLeft:"left",a:"left",A:"left",ArrowRight:"right",d:"right",D:"right",
  ArrowUp:"jump",w:"jump",W:"jump"," ":"jump"};
document.addEventListener("keydown",function(e){
  var k=KEYMAP[e.key];
  if(k){keys[k]=true;if(running)e.preventDefault()}
});
document.addEventListener("keyup",function(e){
  var k=KEYMAP[e.key];if(k)keys[k]=false;
});
function bindButton(id,key){
  var el=$(id);
  ["pointerdown","touchstart"].forEach(function(ev){
    el.addEventListener(ev,function(e){e.preventDefault();keys[key]=true});
  });
  ["pointerup","pointerleave","pointercancel","touchend"].forEach(function(ev){
    el.addEventListener(ev,function(){keys[key]=false});
  });
}
bindButton("#ctl-left","left");bindButton("#ctl-right","right");bindButton("#ctl-jump","jump");

/* ---------- Menu actions ---------- */
$("#btn-upload").addEventListener("click",function(){$("#file-photo").click()});
$("#btn-new-photo").addEventListener("click",function(){$("#file-photo").click()});
$("#file-photo").addEventListener("change",function(){
  var file=this.files[0];this.value="";if(!file)return;
  var url=URL.createObjectURL(file),img=new Image();
  img.onload=function(){URL.revokeObjectURL(url);buildLevel(img,"Meri Photo Wala Level 📸")};
  img.src=url;
});
document.addEventListener("dragover",function(e){e.preventDefault()});
document.addEventListener("drop",function(e){
  e.preventDefault();
  var f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];
  if(f&&f.type.indexOf("image/")===0){
    var url=URL.createObjectURL(f),img=new Image();
    img.onload=function(){URL.revokeObjectURL(url);buildLevel(img,"Meri Photo Wala Level 📸")};
    img.src=url;
  }
});
var DEMO_NAMES={mountain:"Pahari Level 🏔",city:"Sheher Level 🌆",space:"Space Level 🚀",random:"Surprise Level 🎲"};
Array.prototype.forEach.call(document.querySelectorAll("[data-demo]"),function(b){
  b.addEventListener("click",function(){
    var kind=b.getAttribute("data-demo");
    buildLevel(demoScene(kind),DEMO_NAMES[kind]);
  });
});
$("#btn-again").addEventListener("click",function(){
  stars.forEach(function(s){s.taken=false});
  enemies.forEach(function(e){e.dead=false});
  lives=3;starCount=0;elapsed=0;startTime=performance.now();
  finished=false;running=true;resetPlayer(true);updateHud();
  $("#end-screen").classList.add("hidden");
});
$("#btn-restart").addEventListener("click",function(){if(bgImage)$("#btn-again").click()});
$("#btn-menu").addEventListener("click",function(){
  running=false;$("#menu").style.display="grid";
  $("#end-screen").classList.add("hidden");
});
$("#btn-sound").addEventListener("click",function(){
  soundOn=!soundOn;this.textContent=soundOn?"🔊":"🔇";
});
$("#btn-share").addEventListener("click",function(){
  var text="🎮 Maine PhotoQuest mein apni photo ko game level bana kar "
    +starCount+" stars liye aur score "+score()+" banaya! Tum bhi apni photo se level banao: "
    +location.href;
  window.open("https://wa.me/?text="+encodeURIComponent(text),"_blank");
});
})();
