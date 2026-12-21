(function(){
"use strict";
function $(s,r){return (r||document).querySelector(s)}
function $$(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
var toastTimer=null;
function toast(msg){var t=$("#toast");t.textContent=msg;t.classList.add("show");
  clearTimeout(toastTimer);toastTimer=setTimeout(function(){t.classList.remove("show")},2600)}

/* ---------------- State ---------------- */
var W=1280,H=800,zoom=1,mode="RGB",channel="all",showGrid=false;
var layers=[],activeIdx=0,layerSeq=0;
var tool="brush";
var fg={r:30,g:144,b:255},bg={r:255,g:255,b:255};
var selection=null; /* {x,y,w,h} */
var history=[],histIdx=-1;
var display=$("#display"),dctx=display.getContext("2d");
var overlay=$("#overlay"),octx=overlay.getContext("2d");

function makeCanvas(w,h){var c=document.createElement("canvas");c.width=w;c.height=h;return c}
function newLayer(name){
  var c=makeCanvas(W,H);
  return {id:++layerSeq,name:name||("Layer "+layerSeq),canvas:c,ctx:c.getContext("2d"),
          visible:true,opacity:1,blend:"source-over"};
}
function active(){return layers[activeIdx]}

/* ---------------- Color conversion ---------------- */
function rgbToHex(c){return "#"+[c.r,c.g,c.b].map(function(v){return clamp(Math.round(v),0,255).toString(16).padStart(2,"0")}).join("")}
function hexToRgb(h){h=h.replace("#","");if(h.length===3)h=h.split("").map(function(x){return x+x}).join("");
  var n=parseInt(h,16);return{r:(n>>16)&255,g:(n>>8)&255,b:n&255}}
function rgbToCmyk(c){
  var r=c.r/255,g=c.g/255,b=c.b/255,k=1-Math.max(r,g,b);
  if(k>=0.999)return{c:0,m:0,y:0,k:100};
  return{c:Math.round((1-r-k)/(1-k)*100),m:Math.round((1-g-k)/(1-k)*100),
         y:Math.round((1-b-k)/(1-k)*100),k:Math.round(k*100)};
}
function cmykToRgb(c){
  var C=c.c/100,M=c.m/100,Y=c.y/100,K=c.k/100;
  return{r:Math.round(255*(1-C)*(1-K)),g:Math.round(255*(1-M)*(1-K)),b:Math.round(255*(1-Y)*(1-K))};
}
function fgCss(alpha){return "rgba("+fg.r+","+fg.g+","+fg.b+","+(alpha==null?1:alpha)+")"}

/* ---------------- Rendering ---------------- */
function composite(){
  var out=makeCanvas(W,H),ctx=out.getContext("2d");
  layers.forEach(function(L){
    if(!L.visible)return;
    ctx.save();ctx.globalAlpha=L.opacity;ctx.globalCompositeOperation=L.blend;
    ctx.drawImage(L.canvas,0,0);ctx.restore();
  });
  return out;
}
function render(){
  display.width=W;display.height=H;overlay.width=W;overlay.height=H;
  var dw=Math.round(W*zoom),dh=Math.round(H*zoom);
  display.style.width=dw+"px";display.style.height=dh+"px";
  overlay.style.width=dw+"px";overlay.style.height=dh+"px";
  var flat=composite();
  if(channel!=="all"){
    var ctx=flat.getContext("2d"),img=ctx.getImageData(0,0,W,H),d=img.data;
    for(var i=0;i<d.length;i+=4){
      var cm=rgbToCmyk({r:d[i],g:d[i+1],b:d[i+2]}),v=255-Math.round(cm[channel]/100*255);
      d[i]=d[i+1]=d[i+2]=v;d[i+3]=255;
    }
    ctx.putImageData(img,0,0);
  }
  dctx.clearRect(0,0,W,H);dctx.drawImage(flat,0,0);
  drawOverlay();
  $("#st-size").textContent=W+" × "+H+" px";
  $("#st-zoom").textContent=Math.round(zoom*100)+"%";
  $("#st-mode").textContent=mode+(channel!=="all"?" · "+channel.toUpperCase()+" channel":"");
  $("#mode-badge").textContent=mode+" / 8-bit";
  renderLayers();
}
function drawOverlay(){
  octx.clearRect(0,0,W,H);
  if(showGrid){
    octx.strokeStyle="rgba(49,168,255,.35)";octx.lineWidth=1/zoom;
    for(var x=0;x<=W;x+=50){octx.beginPath();octx.moveTo(x,0);octx.lineTo(x,H);octx.stroke()}
    for(var y=0;y<=H;y+=50){octx.beginPath();octx.moveTo(0,y);octx.lineTo(W,y);octx.stroke()}
  }
  if(selection){
    octx.save();
    octx.strokeStyle="#000";octx.setLineDash([6/zoom,4/zoom]);octx.lineWidth=1.4/zoom;
    octx.strokeRect(selection.x,selection.y,selection.w,selection.h);
    octx.strokeStyle="#fff";octx.lineDashOffset=5/zoom;
    octx.strokeRect(selection.x,selection.y,selection.w,selection.h);
    octx.restore();
  }
  if(previewShape){
    octx.save();octx.strokeStyle=fgCss();octx.fillStyle=fgCss(.85);
    octx.lineWidth=Math.max(1,brushSize()/4);
    var s=previewShape;
    if(s.type==="rect"){if(fillShapes())octx.fillRect(s.x,s.y,s.w,s.h);else octx.strokeRect(s.x,s.y,s.w,s.h)}
    if(s.type==="ellipse"){octx.beginPath();octx.ellipse(s.x+s.w/2,s.y+s.h/2,Math.abs(s.w/2),Math.abs(s.h/2),0,0,7);
      if(fillShapes())octx.fill();else octx.stroke()}
    if(s.type==="line"){octx.lineCap="round";octx.lineWidth=brushSize();
      octx.beginPath();octx.moveTo(s.x1,s.y1);octx.lineTo(s.x2,s.y2);octx.stroke()}
    if(s.type==="crop"){octx.strokeStyle="#31a8ff";octx.setLineDash([]);
      octx.strokeRect(s.x,s.y,s.w,s.h);
      octx.fillStyle="rgba(0,0,0,.45)";
      octx.fillRect(0,0,W,s.y);octx.fillRect(0,s.y+s.h,W,H-s.y-s.h);
      octx.fillRect(0,s.y,s.x,s.h);octx.fillRect(s.x+s.w,s.y,W-s.x-s.w,s.h)}
    octx.restore();
  }
}
function fitZoom(){
  var wrap=$("#stage-wrap");
  zoom=clamp(Math.min((wrap.clientWidth-90)/W,(wrap.clientHeight-90)/H),0.05,4);
  render();
}

/* ---------------- History ---------------- */
function snapshot(label){
  var state={label:label,W:W,H:H,activeIdx:activeIdx,
    layers:layers.map(function(L){return{name:L.name,visible:L.visible,opacity:L.opacity,
      blend:L.blend,data:L.canvas.toDataURL()}})};
  history=history.slice(0,histIdx+1);history.push(state);
  if(history.length>30)history.shift();
  histIdx=history.length-1;renderHistory();
}
function restore(state){
  W=state.W;H=state.H;layers=[];var pending=state.layers.length;
  state.layers.forEach(function(s,i){
    var L=newLayer(s.name);L.visible=s.visible;L.opacity=s.opacity;L.blend=s.blend;
    layers[i]=L;
    var img=new Image();
    img.onload=function(){L.ctx.drawImage(img,0,0);if(--pending===0){activeIdx=clamp(state.activeIdx,0,layers.length-1);render()}};
    img.src=s.data;
  });
  if(!pending)render();
}
function renderHistory(){
  $("#history-list").innerHTML=history.map(function(h,i){
    return '<div class="hist'+(i===histIdx?" current":"")+'" data-hist="'+i+'">'+esc(h.label)+"</div>"}).join("");
  $$("[data-hist]").forEach(function(el){el.addEventListener("click",function(){
    histIdx=parseInt(el.getAttribute("data-hist"),10);restore(history[histIdx]);renderHistory();})});
}
function undo(){if(histIdx>0){histIdx--;restore(history[histIdx]);renderHistory();toast("Undo")}}
function redo(){if(histIdx<history.length-1){histIdx++;restore(history[histIdx]);renderHistory();toast("Redo")}}

/* ---------------- Layers panel ---------------- */
function renderLayers(){
  var list=$("#layer-list");if(!list)return;
  list.innerHTML="";
  for(var i=layers.length-1;i>=0;i--){
    (function(i){
      var L=layers[i],row=document.createElement("div");
      row.className="layer"+(i===activeIdx?" active":"");
      var thumb=makeCanvas(88,64),tctx=thumb.getContext("2d");
      tctx.drawImage(L.canvas,0,0,88,64);
      row.innerHTML='<button class="eye" title="Show/hide">'+(L.visible?"👁":"🚫")+'</button>'
        +'<span class="lname">'+esc(L.name)+"</span>";
      row.insertBefore(thumb,row.children[1]);
      row.addEventListener("click",function(e){
        if(e.target.classList.contains("eye")){L.visible=!L.visible;render();return}
        activeIdx=i;syncLayerControls();renderLayers();
      });
      row.addEventListener("dblclick",function(){
        var name=prompt("Layer name:",L.name);
        if(name){L.name=name;renderLayers()}
      });
      list.appendChild(row);
    })(i);
  }
  syncLayerControls();
}
function syncLayerControls(){
  var L=active();if(!L)return;
  $("#layer-opacity").value=Math.round(L.opacity*100);
  $("#layer-opacity-out").textContent=Math.round(L.opacity*100)+"%";
  $("#layer-blend").value=L.blend;
}
$("#layer-opacity").addEventListener("input",function(){
  if(active()){active().opacity=this.value/100;$("#layer-opacity-out").textContent=this.value+"%";render()}
});
$("#layer-opacity").addEventListener("change",function(){snapshot("Layer opacity")});
$("#layer-blend").addEventListener("change",function(){
  if(active()){active().blend=this.value;render();snapshot("Blend: "+this.options[this.selectedIndex].text)}
});

/* ---------------- Tools ---------------- */
var TOOLS=[
 ["move","✥","Move (V)"],["marquee","⬚","Rectangular Marquee (M)"],["lasso","◠","Lasso (L)"],
 ["crop","⛶","Crop (C)"],["eyedropper","💧","Eyedropper (I)"],["brush","🖌","Brush (B)"],
 ["pencil","✏️","Pencil (N)"],["eraser","🧽","Eraser (E)"],["clone","⧉","Clone Stamp (S) — Alt+click sets source"],
 ["gradient","🌈","Gradient (G)"],["bucket","🪣","Paint Bucket (U)"],["blur-tool","💦","Blur Tool (R)"],
 ["text","T","Type Tool (T)"],["rect","▭","Rectangle (Q)"],["ellipse","◯","Ellipse (O)"],
 ["line","╱","Line (W)"],["hand","✋","Hand / Pan (H)"],["zoom","🔍","Zoom (Z)"]
];
var TOOL_NAMES={};TOOLS.forEach(function(t){TOOL_NAMES[t[0]]=t[2].replace(/\s*\(.*\)/,"")});
function buildToolbar(){
  var bar=$("#toolbar");bar.innerHTML="";
  TOOLS.forEach(function(t,i){
    if(i===5||i===12){var sep=document.createElement("div");sep.className="sep";bar.appendChild(sep)}
    var b=document.createElement("button");
    b.className="tool"+(t[0]===tool?" active":"");b.textContent=t[1];b.title=t[2];
    b.setAttribute("data-tool",t[0]);
    b.addEventListener("click",function(){setTool(t[0])});
    bar.appendChild(b);
  });
  var sep=document.createElement("div");sep.className="sep";bar.appendChild(sep);
  var fgbg=document.createElement("div");fgbg.className="fgbg";
  fgbg.title="Foreground / Background — click to swap (X)";
  fgbg.innerHTML='<div class="bgc" id="bg-swatch"></div><div class="fgc" id="fg-swatch"></div>';
  fgbg.addEventListener("click",swapColors);
  bar.appendChild(fgbg);
}
function setTool(t){
  tool=t;$("#tool-name").textContent=TOOL_NAMES[t]||t;
  $$(".tool").forEach(function(b){b.classList.toggle("active",b.getAttribute("data-tool")===t)});
  display.style.cursor={move:"move",hand:"grab",zoom:"zoom-in",text:"text",eyedropper:"copy"}[t]||"crosshair";
}
function brushSize(){return parseInt($("#opt-size").value,10)}
function brushOpacity(){return parseInt($("#opt-opacity").value,10)/100}
function hardness(){return parseInt($("#opt-hardness").value,10)/100}
function fillShapes(){return $("#opt-fill").checked}
[["opt-size","opt-size-out"," px"],["opt-opacity","opt-opacity-out","%"],["opt-hardness","opt-hardness-out","%"]]
.forEach(function(cfg){
  $("#"+cfg[0]).addEventListener("input",function(){$("#"+cfg[1]).textContent=this.value+cfg[2]});
});

/* ---------------- Color panel ---------------- */
var sliderRefs={};
function buildSliders(containerId,channels,max,labels,onInput){
  var box=$(containerId);box.innerHTML="";
  channels.forEach(function(ch){
    var row=document.createElement("div");row.className="slider-row";
    row.innerHTML="<b>"+labels[ch]+"</b>";
    var input=document.createElement("input");input.type="range";input.min=0;input.max=max;
    var out=document.createElement("output");
    input.addEventListener("input",function(){out.textContent=input.value;onInput(ch,parseInt(input.value,10))});
    row.appendChild(input);row.appendChild(out);box.appendChild(row);
    sliderRefs[ch]={input:input,out:out};
  });
}
function syncColorUI(){
  $("#fg-picker").value=rgbToHex(fg);
  $("#fg-hex").value=rgbToHex(fg);
  var cm=rgbToCmyk(fg);
  $("#color-readout").textContent="RGB "+fg.r+", "+fg.g+", "+fg.b
    +" · CMYK "+cm.c+"%, "+cm.m+"%, "+cm.y+"%, "+cm.k+"%";
  [["r",fg.r],["g",fg.g],["b",fg.b],["c",cm.c],["m",cm.m],["y",cm.y],["k",cm.k]].forEach(function(p){
    if(sliderRefs[p[0]]){sliderRefs[p[0]].input.value=p[1];sliderRefs[p[0]].out.textContent=p[1]}
  });
  var fgs=$("#fg-swatch"),bgs=$("#bg-swatch");
  if(fgs)fgs.style.background=rgbToHex(fg);
  if(bgs)bgs.style.background=rgbToHex(bg);
}
function setFg(c){fg={r:clamp(Math.round(c.r),0,255),g:clamp(Math.round(c.g),0,255),b:clamp(Math.round(c.b),0,255)};syncColorUI()}
function swapColors(){var t=fg;fg=bg;bg=t;syncColorUI();toast("Colors swapped")}
buildSliders("#rgb-sliders",["r","g","b"],255,{r:"R",g:"G",b:"B"},function(ch,v){fg[ch]=v;syncColorUI()});
buildSliders("#cmyk-sliders",["c","m","y","k"],100,{c:"C",m:"M",y:"Y",k:"K"},function(ch,v){
  var cm=rgbToCmyk(fg);cm[ch]=v;setFg(cmykToRgb(cm));
});
$("#fg-picker").addEventListener("input",function(){setFg(hexToRgb(this.value))});
$("#fg-hex").addEventListener("change",function(){
  if(/^#?[0-9a-fA-F]{3,6}$/.test(this.value.trim()))setFg(hexToRgb(this.value.trim()));
  else syncColorUI();
});
var SWATCHES=["#000000","#434343","#666666","#999999","#cccccc","#ffffff","#ff0000","#ff6d01","#f1c232","#6aa84f",
"#45818e","#3d85c6","#674ea7","#a64d79","#e06666","#f6b26b","#ffd966","#93c47d","#76a5af","#8e7cc3",
"#00ffff","#ff00ff","#ffff00","#00ff00","#0000ff","#1e90ff","#001e36","#31a8ff","#c9a227","#7b2d26"];
$("#swatches").innerHTML=SWATCHES.map(function(c){
  return '<button class="swatch" data-color="'+c+'" style="background:'+c+'" title="'+c+'"></button>'}).join("");
$$(".swatch").forEach(function(s){s.addEventListener("click",function(){setFg(hexToRgb(s.getAttribute("data-color")))} )});
$$("#channel-btns button").forEach(function(b){b.addEventListener("click",function(){
  channel=b.getAttribute("data-ch");
  $$("#channel-btns button").forEach(function(x){x.classList.toggle("active",x===b)});
  if(channel!=="all"&&mode!=="CMYK")setMode("CMYK");
  render();
  toast(channel==="all"?"All channels":channel.toUpperCase()+" channel preview");
})});
function setMode(m){
  mode=m;
  if(m==="RGB"){channel="all";
    $$("#channel-btns button").forEach(function(x){x.classList.toggle("active",x.getAttribute("data-ch")==="all")});}
  render();toast("Color mode: "+m);
}

/* ---------------- Pointer tools ---------------- */
var drawing=false,startPt=null,lastPt=null,previewShape=null,cloneSource=null,moveSnapshot=null,lassoPts=[];
function pos(e){
  var r=display.getBoundingClientRect();
  return{x:(e.clientX-r.left)/r.width*W,y:(e.clientY-r.top)/r.height*H};
}
function clipToSelection(ctx){
  if(selection){ctx.beginPath();ctx.rect(selection.x,selection.y,selection.w,selection.h);ctx.clip()}
}
function stamp(ctx,p,erase){
  var size=brushSize(),r=size/2;
  ctx.save();clipToSelection(ctx);
  if(erase)ctx.globalCompositeOperation="destination-out";
  var hard=hardness();
  if(tool==="pencil"||hard>0.95){
    ctx.globalAlpha=brushOpacity();ctx.fillStyle=erase?"#000":fgCss();
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);ctx.fill();
  }else{
    var grad=ctx.createRadialGradient(p.x,p.y,r*hard,p.x,p.y,r);
    var col=erase?"0,0,0":(fg.r+","+fg.g+","+fg.b);
    grad.addColorStop(0,"rgba("+col+","+brushOpacity()+")");
    grad.addColorStop(1,"rgba("+col+",0)");
    ctx.fillStyle=grad;ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);ctx.fill();
  }
  ctx.restore();
}
function strokeLine(ctx,a,b,erase){
  var dist=Math.hypot(b.x-a.x,b.y-a.y),steps=Math.max(1,Math.floor(dist/Math.max(1,brushSize()/6)));
  for(var i=0;i<=steps;i++)
    stamp(ctx,{x:a.x+(b.x-a.x)*i/steps,y:a.y+(b.y-a.y)*i/steps},erase);
}
function floodFill(ctx,sx,sy){
  sx=Math.floor(sx);sy=Math.floor(sy);
  if(sx<0||sy<0||sx>=W||sy>=H)return;
  var img=ctx.getImageData(0,0,W,H),d=img.data;
  var idx=(sy*W+sx)*4,target=[d[idx],d[idx+1],d[idx+2],d[idx+3]];
  var fill=[fg.r,fg.g,fg.b,Math.round(255*brushOpacity())];
  if(target.join()===fill.join())return;
  var tol=32,stack=[[sx,sy]],seen=new Uint8Array(W*H);
  function match(i){
    return Math.abs(d[i]-target[0])<=tol&&Math.abs(d[i+1]-target[1])<=tol
      &&Math.abs(d[i+2]-target[2])<=tol&&Math.abs(d[i+3]-target[3])<=tol;
  }
  while(stack.length){
    var pt=stack.pop(),x=pt[0],y=pt[1];
    if(x<0||y<0||x>=W||y>=H)continue;
    var p=y*W+x;if(seen[p])continue;seen[p]=1;
    var i=p*4;if(!match(i))continue;
    if(selection&&(x<selection.x||y<selection.y||x>selection.x+selection.w||y>selection.y+selection.h))continue;
    d[i]=fill[0];d[i+1]=fill[1];d[i+2]=fill[2];d[i+3]=fill[3];
    stack.push([x+1,y],[x-1,y],[x,y+1],[x,y-1]);
  }
  ctx.putImageData(img,0,0);
}
function pickColor(p){
  var flat=composite(),d=flat.getContext("2d").getImageData(
    clamp(Math.floor(p.x),0,W-1),clamp(Math.floor(p.y),0,H-1),1,1).data;
  setFg({r:d[0],g:d[1],b:d[2]});
  toast("Picked "+rgbToHex(fg)+" · CMYK "+JSON.stringify(rgbToCmyk(fg)).replace(/[{"}]/g,""));
}
display.addEventListener("pointerdown",function(e){
  var p=pos(e);startPt=p;lastPt=p;drawing=true;
  display.setPointerCapture(e.pointerId);
  var L=active();if(!L)return;
  if(tool==="eyedropper"){pickColor(p);drawing=false;return}
  if(tool==="zoom"){zoom=clamp(zoom*(e.altKey?0.8:1.25),0.05,8);render();drawing=false;return}
  if(tool==="bucket"){floodFill(L.ctx,p.x,p.y);render();snapshot("Paint Bucket");drawing=false;return}
  if(tool==="clone"&&e.altKey){cloneSource={x:p.x,y:p.y,canvas:composite()};toast("Clone source set");drawing=false;return}
  if(tool==="text"){addText(p);drawing=false;return}
  if(tool==="move"){
    moveSnapshot=makeCanvas(W,H);moveSnapshot.getContext("2d").drawImage(L.canvas,0,0);return;
  }
  if(tool==="brush"||tool==="pencil"||tool==="eraser"){
    stamp(L.ctx,p,tool==="eraser");render();return;
  }
  if(tool==="lasso"){lassoPts=[p];return}
});
display.addEventListener("pointermove",function(e){
  var p=pos(e);
  $("#st-cursor").textContent=Math.round(p.x)+", "+Math.round(p.y);
  if(!drawing||!startPt)return;
  var L=active();if(!L)return;
  if(tool==="brush"||tool==="pencil"||tool==="eraser"){
    strokeLine(L.ctx,lastPt,p,tool==="eraser");render();
  }else if(tool==="clone"){
    if(!cloneSource){toast("Alt+click first to set clone source");drawing=false;return}
    var dx=p.x-startPt.x,dy=p.y-startPt.y;
    L.ctx.save();clipToSelection(L.ctx);
    L.ctx.beginPath();L.ctx.arc(p.x,p.y,brushSize()/2,0,7);L.ctx.clip();
    L.ctx.globalAlpha=brushOpacity();
    L.ctx.drawImage(cloneSource.canvas,dx-(startPt.x-cloneSource.x),dy-(startPt.y-cloneSource.y));
    L.ctx.restore();render();
  }else if(tool==="blur-tool"){
    var r=brushSize()/2,tmp=makeCanvas(W,H),tctx=tmp.getContext("2d");
    tctx.filter="blur(4px)";tctx.drawImage(L.canvas,0,0);
    L.ctx.save();L.ctx.beginPath();L.ctx.arc(p.x,p.y,r,0,7);L.ctx.clip();
    L.ctx.globalAlpha=0.6;L.ctx.drawImage(tmp,0,0);L.ctx.restore();render();
  }else if(tool==="move"&&moveSnapshot){
    L.ctx.clearRect(0,0,W,H);
    L.ctx.drawImage(moveSnapshot,Math.round(p.x-startPt.x),Math.round(p.y-startPt.y));
    render();
  }else if(tool==="hand"){
    var wrap=$("#stage-wrap");
    wrap.scrollLeft-=(e.movementX||0);wrap.scrollTop-=(e.movementY||0);
  }else if(tool==="marquee"||tool==="crop"||tool==="rect"||tool==="ellipse"){
    previewShape={type:tool==="marquee"?"crop":tool,
      x:Math.min(startPt.x,p.x),y:Math.min(startPt.y,p.y),
      w:Math.abs(p.x-startPt.x),h:Math.abs(p.y-startPt.y)};
    if(tool==="marquee")previewShape.type="crop";
    drawOverlay();
  }else if(tool==="line"||tool==="gradient"){
    previewShape={type:"line",x1:startPt.x,y1:startPt.y,x2:p.x,y2:p.y};drawOverlay();
  }else if(tool==="lasso"){
    lassoPts.push(p);
    octx.clearRect(0,0,W,H);octx.strokeStyle="#31a8ff";octx.lineWidth=1.5/zoom;
    octx.beginPath();lassoPts.forEach(function(pt,i){i?octx.lineTo(pt.x,pt.y):octx.moveTo(pt.x,pt.y)});
    octx.stroke();
  }
  lastPt=p;
});
display.addEventListener("pointerup",function(e){
  if(!drawing)return;drawing=false;
  var p=pos(e),L=active();if(!L)return;
  var changed=false,label=TOOL_NAMES[tool];
  if(["brush","pencil","eraser","clone","blur-tool","move"].indexOf(tool)>-1)changed=true;
  if(tool==="marquee"&&previewShape){
    selection={x:Math.round(previewShape.x),y:Math.round(previewShape.y),
               w:Math.round(previewShape.w),h:Math.round(previewShape.h)};
    if(selection.w<2||selection.h<2)selection=null;
    label="Marquee Select";
  }
  if(tool==="lasso"&&lassoPts.length>2){
    var xs=lassoPts.map(function(q){return q.x}),ys=lassoPts.map(function(q){return q.y});
    selection={x:Math.round(Math.min.apply(null,xs)),y:Math.round(Math.min.apply(null,ys)),
      w:Math.round(Math.max.apply(null,xs)-Math.min.apply(null,xs)),
      h:Math.round(Math.max.apply(null,ys)-Math.min.apply(null,ys))};
    label="Lasso Select";
  }
  if(tool==="crop"&&previewShape&&previewShape.w>4&&previewShape.h>4){
    cropTo(Math.round(previewShape.x),Math.round(previewShape.y),
           Math.round(previewShape.w),Math.round(previewShape.h));
    changed=true;label="Crop";
  }
  if((tool==="rect"||tool==="ellipse")&&previewShape){
    L.ctx.save();clipToSelection(L.ctx);
    L.ctx.globalAlpha=brushOpacity();L.ctx.fillStyle=fgCss();L.ctx.strokeStyle=fgCss();
    L.ctx.lineWidth=Math.max(1,brushSize()/4);
    var s=previewShape;
    if(tool==="rect"){fillShapes()?L.ctx.fillRect(s.x,s.y,s.w,s.h):L.ctx.strokeRect(s.x,s.y,s.w,s.h)}
    else{L.ctx.beginPath();L.ctx.ellipse(s.x+s.w/2,s.y+s.h/2,Math.abs(s.w/2),Math.abs(s.h/2),0,0,7);
      fillShapes()?L.ctx.fill():L.ctx.stroke()}
    L.ctx.restore();changed=true;
  }
  if(tool==="line"&&previewShape){
    L.ctx.save();clipToSelection(L.ctx);
    L.ctx.globalAlpha=brushOpacity();L.ctx.strokeStyle=fgCss();
    L.ctx.lineWidth=brushSize();L.ctx.lineCap="round";
    L.ctx.beginPath();L.ctx.moveTo(startPt.x,startPt.y);L.ctx.lineTo(p.x,p.y);L.ctx.stroke();
    L.ctx.restore();changed=true;
  }
  if(tool==="gradient"){
    L.ctx.save();clipToSelection(L.ctx);
    var grad=L.ctx.createLinearGradient(startPt.x,startPt.y,p.x,p.y);
    grad.addColorStop(0,fgCss(brushOpacity()));
    grad.addColorStop(1,"rgba("+bg.r+","+bg.g+","+bg.b+","+brushOpacity()+")");
    L.ctx.fillStyle=grad;
    if(selection)L.ctx.fillRect(selection.x,selection.y,selection.w,selection.h);
    else L.ctx.fillRect(0,0,W,H);
    L.ctx.restore();changed=true;label="Gradient";
  }
  previewShape=null;startPt=null;moveSnapshot=null;
  render();
  if(changed)snapshot(label);
});
function addText(p){
  showModal("<h2>Type Tool</h2>"
    +'<div class="field"><label>Text</label><input id="m-text" placeholder="Type something…"></div>'
    +'<div class="actions"><button id="m-cancel">Cancel</button>'
    +'<button class="primary" id="m-ok">Add Text</button></div>',function(){
    $("#m-text").focus();
    $("#m-cancel").onclick=closeModal;
    $("#m-ok").onclick=function(){
      var text=$("#m-text").value.trim();closeModal();if(!text)return;
      var L=active(),size=parseInt($("#opt-fontsize").value,10)||64;
      var L2=newLayer("Text: "+text.slice(0,18));
      layers.splice(activeIdx+1,0,L2);activeIdx++;
      L2.ctx.save();
      L2.ctx.font=($("#opt-italic").checked?"italic ":"")+($("#opt-bold").checked?"bold ":"")
        +size+"px "+$("#opt-font").value;
      L2.ctx.fillStyle=fgCss(brushOpacity());L2.ctx.textBaseline="top";
      L2.ctx.fillText(text,p.x,p.y);
      L2.ctx.restore();
      render();snapshot("Type Tool");toast("Text layer added");
    };
  });
}
function cropTo(x,y,w,h){
  layers.forEach(function(L){
    var c=makeCanvas(w,h);c.getContext("2d").drawImage(L.canvas,-x,-y);
    L.canvas=c;L.ctx=c.getContext("2d");
  });
  W=w;H=h;selection=null;fitZoom();
}
function resizeDocument(nw,nh,scaleContent){
  layers.forEach(function(L){
    var c=makeCanvas(nw,nh),ctx=c.getContext("2d");
    if(scaleContent)ctx.drawImage(L.canvas,0,0,nw,nh);
    else ctx.drawImage(L.canvas,Math.round((nw-W)/2),Math.round((nh-H)/2));
    L.canvas=c;L.ctx=ctx;
  });
  W=nw;H=nh;selection=null;fitZoom();
}
function transformAll(kind){
  var swap=(kind==="cw"||kind==="ccw"),nw=swap?H:W,nh=swap?W:H;
  layers.forEach(function(L){
    var c=makeCanvas(nw,nh),ctx=c.getContext("2d");
    ctx.save();
    if(kind==="cw"){ctx.translate(nw,0);ctx.rotate(Math.PI/2)}
    if(kind==="ccw"){ctx.translate(0,nh);ctx.rotate(-Math.PI/2)}
    if(kind==="flip-h"){ctx.translate(nw,0);ctx.scale(-1,1)}
    if(kind==="flip-v"){ctx.translate(0,nh);ctx.scale(1,-1)}
    ctx.drawImage(L.canvas,0,0);ctx.restore();
    L.canvas=c;L.ctx=ctx;
  });
  W=nw;H=nh;selection=null;fitZoom();
}

/* ---------------- Adjustments & filters ---------------- */
function mapPixels(fn){
  var L=active();if(!L)return;
  var img=L.ctx.getImageData(0,0,W,H),d=img.data;
  for(var i=0;i<d.length;i+=4){
    if(selection){
      var px=(i/4)%W,py=Math.floor(i/4/W);
      if(px<selection.x||py<selection.y||px>selection.x+selection.w||py>selection.y+selection.h)continue;
    }
    var out=fn(d[i],d[i+1],d[i+2],d[i+3]);
    d[i]=clamp(out[0],0,255);d[i+1]=clamp(out[1],0,255);d[i+2]=clamp(out[2],0,255);
    if(out.length>3)d[i+3]=clamp(out[3],0,255);
  }
  L.ctx.putImageData(img,0,0);render();
}
function convolution(kernel,divisor,offset){
  var L=active();if(!L)return;
  var src=L.ctx.getImageData(0,0,W,H),out=L.ctx.createImageData(W,H);
  var s=src.data,o=out.data,side=Math.sqrt(kernel.length),half=Math.floor(side/2);
  for(var y=0;y<H;y++)for(var x=0;x<W;x++){
    var r=0,g=0,b=0;
    for(var ky=0;ky<side;ky++)for(var kx=0;kx<side;kx++){
      var xx=clamp(x+kx-half,0,W-1),yy=clamp(y+ky-half,0,H-1),i=(yy*W+xx)*4;
      var kv=kernel[ky*side+kx];r+=s[i]*kv;g+=s[i+1]*kv;b+=s[i+2]*kv;
    }
    var oi=(y*W+x)*4;
    o[oi]=clamp(r/divisor+offset,0,255);o[oi+1]=clamp(g/divisor+offset,0,255);
    o[oi+2]=clamp(b/divisor+offset,0,255);o[oi+3]=s[oi+3];
  }
  L.ctx.putImageData(out,0,0);render();
}
var ADJUSTMENTS={
  invert:function(){mapPixels(function(r,g,b){return[255-r,255-g,255-b]})},
  grayscale:function(){mapPixels(function(r,g,b){var v=0.299*r+0.587*g+0.114*b;return[v,v,v]})},
  sepia:function(){mapPixels(function(r,g,b){return[
    r*0.393+g*0.769+b*0.189,r*0.349+g*0.686+b*0.168,r*0.272+g*0.534+b*0.131]})},
  posterize:function(){mapPixels(function(r,g,b){var q=function(v){return Math.round(v/64)*64};return[q(r),q(g),q(b)]})},
  threshold:function(){mapPixels(function(r,g,b){var v=(0.299*r+0.587*g+0.114*b)>128?255:0;return[v,v,v]})}
};
function adjustmentDialog(kind){
  if(ADJUSTMENTS[kind]){ADJUSTMENTS[kind]();snapshot("Adjustment: "+kind);return}
  var L=active();if(!L)return;
  var original=makeCanvas(W,H);original.getContext("2d").drawImage(L.canvas,0,0);
  var fields={
    brightness:[["Brightness",-100,100,0],["Contrast",-100,100,0]],
    huesat:[["Hue",-180,180,0],["Saturation",-100,100,0],["Lightness",-100,100,0]],
    levels:[["Black Point",0,200,0],["Gamma",10,300,100],["White Point",55,255,255]]
  }[kind];
  var title={brightness:"Brightness / Contrast",huesat:"Hue / Saturation",levels:"Levels"}[kind];
  showModal("<h2>"+title+"</h2>"+fields.map(function(f,i){
    return '<div class="field"><label>'+f[0]+' <output id="adj-out-'+i+'">'+f[3]+'</output></label>'
      +'<input type="range" id="adj-'+i+'" min="'+f[1]+'" max="'+f[2]+'" value="'+f[3]+'" style="width:100%"></div>';
  }).join("")+'<div class="actions"><button id="m-cancel">Cancel</button>'
    +'<button class="primary" id="m-ok">Apply</button></div>',function(){
    function applyPreview(){
      var vals=fields.map(function(f,i){
        var v=parseInt($("#adj-"+i).value,10);$("#adj-out-"+i).textContent=v;return v});
      L.ctx.clearRect(0,0,W,H);L.ctx.drawImage(original,0,0);
      if(kind==="brightness"){
        var br=vals[0]*2.55,ct=vals[1]/100,f=(259*(ct*255+255))/(255*(259-ct*255));
        mapPixels(function(r,g,b){return[f*(r-128)+128+br,f*(g-128)+128+br,f*(b-128)+128+br]});
      }else if(kind==="huesat"){
        L.ctx.save();L.ctx.filter="hue-rotate("+vals[0]+"deg) saturate("+(100+vals[1])+"%) brightness("+(100+vals[2])+"%)";
        L.ctx.clearRect(0,0,W,H);L.ctx.drawImage(original,0,0);L.ctx.restore();render();
      }else if(kind==="levels"){
        var bp=vals[0],gamma=vals[1]/100,wp=Math.max(bp+1,vals[2]);
        mapPixels(function(r,g,b){
          var lv=function(v){return 255*Math.pow(clamp((v-bp)/(wp-bp),0,1),1/gamma)};
          return[lv(r),lv(g),lv(b)]});
      }
    }
    fields.forEach(function(f,i){$("#adj-"+i).addEventListener("input",applyPreview)});
    $("#m-cancel").onclick=function(){
      L.ctx.clearRect(0,0,W,H);L.ctx.drawImage(original,0,0);render();closeModal()};
    $("#m-ok").onclick=function(){closeModal();snapshot(title)};
  });
}
var FILTERS={
  blur:function(){convolution([1,2,1,2,4,2,1,2,1],16,0)},
  sharpen:function(){convolution([0,-1,0,-1,5,-1,0,-1,0],1,0)},
  emboss:function(){convolution([-2,-1,0,-1,1,1,0,1,2],1,128)},
  edge:function(){convolution([-1,-1,-1,-1,8,-1,-1,-1,-1],1,0)},
  noise:function(){mapPixels(function(r,g,b){var n=(Math.random()-0.5)*70;return[r+n,g+n,b+n]})},
  pixelate:function(){
    var L=active(),size=12,tmp=makeCanvas(Math.ceil(W/size),Math.ceil(H/size));
    tmp.getContext("2d").drawImage(L.canvas,0,0,tmp.width,tmp.height);
    L.ctx.save();L.ctx.imageSmoothingEnabled=false;
    L.ctx.clearRect(0,0,W,H);L.ctx.drawImage(tmp,0,0,W,H);L.ctx.restore();render();
  },
  vignette:function(){
    var L=active(),grad=L.ctx.createRadialGradient(W/2,H/2,Math.min(W,H)*0.35,W/2,H/2,Math.max(W,H)*0.75);
    grad.addColorStop(0,"rgba(0,0,0,0)");grad.addColorStop(1,"rgba(0,0,0,0.65)");
    L.ctx.fillStyle=grad;L.ctx.fillRect(0,0,W,H);render();
  }
};
$$("[data-adj]").forEach(function(b){b.addEventListener("click",function(){adjustmentDialog(b.getAttribute("data-adj"))})});
$$("[data-filter]").forEach(function(b){b.addEventListener("click",function(){
  var f=b.getAttribute("data-filter");FILTERS[f]();snapshot("Filter: "+f);toast("Filter applied: "+f);
})});

/* ---------------- Modal ---------------- */
function showModal(html,onReady){
  $("#modal-box").innerHTML=html;
  $("#modal-back").classList.add("show");
  if(onReady)onReady();
}
function closeModal(){$("#modal-back").classList.remove("show")}
$("#modal-back").addEventListener("click",function(e){if(e.target===this)closeModal()});

/* ---------------- Document actions ---------------- */
function newDocument(w,h,bgColor){
  W=w;H=h;layers=[];layerSeq=0;selection=null;history=[];histIdx=-1;
  var base=newLayer("Background");
  if(bgColor!=="transparent"){
    base.ctx.fillStyle=bgColor==="black"?"#000":"#fff";base.ctx.fillRect(0,0,W,H);
  }
  layers=[base];activeIdx=0;
  fitZoom();snapshot("New Document");
}
function download(blob,name){
  var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(function(){URL.revokeObjectURL(a.href)},4000);
}
function exportImage(type){
  var flat=composite();
  if(type==="image/jpeg"||type==="image/webp"){
    var c=makeCanvas(W,H),ctx=c.getContext("2d");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,W,H);ctx.drawImage(flat,0,0);flat=c;
  }
  flat.toBlob(function(blob){
    download(blob,"photostudio."+type.split("/")[1].replace("jpeg","jpg"));
    toast("Exported "+type.split("/")[1].toUpperCase());
  },type,0.95);
}
/* CMYK TIFF writer (uncompressed, photometric = Separated/CMYK) */
function exportCmykTiff(){
  var flat=composite(),d=flat.getContext("2d").getImageData(0,0,W,H).data;
  var pixels=new Uint8Array(W*H*4);
  for(var i=0,j=0;i<d.length;i+=4,j+=4){
    var cm=rgbToCmyk({r:d[i],g:d[i+1],b:d[i+2]});
    pixels[j]=Math.round(cm.c/100*255);pixels[j+1]=Math.round(cm.m/100*255);
    pixels[j+2]=Math.round(cm.y/100*255);pixels[j+3]=Math.round(cm.k/100*255);
  }
  var entries=[
    [256,4,1,W],[257,4,1,H],[258,3,4,0],[259,3,1,1],[262,3,1,5],
    [273,4,1,0],[277,3,1,4],[278,4,1,H],[279,4,1,pixels.length],[284,3,1,1]
  ];
  var ifdOffset=8,entryCount=entries.length;
  var bitsOffset=ifdOffset+2+entryCount*12+4;
  var stripOffset=bitsOffset+8;
  entries[2][3]=bitsOffset;entries[5][3]=stripOffset;
  var buf=new ArrayBuffer(stripOffset+pixels.length),view=new DataView(buf);
  view.setUint8(0,0x49);view.setUint8(1,0x49);view.setUint16(2,42,true);
  view.setUint32(4,ifdOffset,true);view.setUint16(ifdOffset,entryCount,true);
  entries.forEach(function(en,i){
    var o=ifdOffset+2+i*12;
    view.setUint16(o,en[0],true);view.setUint16(o+2,en[1],true);
    view.setUint32(o+4,en[2],true);
    if(en[1]===3&&en[2]===1)view.setUint16(o+8,en[3],true);
    else view.setUint32(o+8,en[3],true);
  });
  view.setUint32(ifdOffset+2+entryCount*12,0,true);
  for(var b=0;b<4;b++)view.setUint16(bitsOffset+b*2,8,true);
  new Uint8Array(buf).set(pixels,stripOffset);
  download(new Blob([buf],{type:"image/tiff"}),"photostudio-cmyk.tif");
  toast("CMYK TIFF exported for print 🖨️");
}
function saveProject(){
  var project={app:"PhotoStudio Pro",version:1,W:W,H:H,mode:mode,activeIdx:activeIdx,
    layers:layers.map(function(L){return{name:L.name,visible:L.visible,opacity:L.opacity,
      blend:L.blend,data:L.canvas.toDataURL("image/png")}})};
  download(new Blob([JSON.stringify(project)],{type:"application/json"}),"project.psweb");
  toast("Project saved with "+layers.length+" layers");
}
function loadImageFile(file,asLayer){
  var url=URL.createObjectURL(file),img=new Image();
  img.onload=function(){
    URL.revokeObjectURL(url);
    if(asLayer){
      var L=newLayer(file.name.replace(/\.[^.]+$/,"").slice(0,24)||"Placed Image");
      var scale=Math.min(W/img.width,H/img.height,1);
      var dw=Math.round(img.width*scale),dh=Math.round(img.height*scale);
      L.ctx.drawImage(img,Math.round((W-dw)/2),Math.round((H-dh)/2),dw,dh);
      layers.splice(activeIdx+1,0,L);activeIdx++;
      render();snapshot("Place Image");
    }else{
      W=img.width;H=img.height;layers=[];layerSeq=0;selection=null;history=[];histIdx=-1;
      var base=newLayer("Background");base.ctx.drawImage(img,0,0);
      layers=[base];activeIdx=0;fitZoom();snapshot("Open Image");
    }
    toast("Image loaded: "+img.width+" × "+img.height);
  };
  img.src=url;
}
$("#file-open").addEventListener("change",function(){if(this.files[0])loadImageFile(this.files[0],false);this.value=""});
$("#file-layer").addEventListener("change",function(){if(this.files[0])loadImageFile(this.files[0],true);this.value=""});
$("#file-project").addEventListener("change",function(){
  var file=this.files[0];this.value="";if(!file)return;
  file.text().then(function(text){
    var p=JSON.parse(text);
    mode=p.mode||"RGB";
    restore({label:"Open Project",W:p.W,H:p.H,activeIdx:p.activeIdx||0,layers:p.layers});
    history=[];histIdx=-1;
    setTimeout(function(){snapshot("Open Project");fitZoom()},350);
    toast("Project opened");
  }).catch(function(){toast("Could not open that project file")});
});

var ACTIONS={
  "new":function(){
    showModal("<h2>New Document</h2>"
      +'<div class="preset-row">'
      +[["HD 1920×1080",1920,1080],["Square 1080×1080",1080,1080],["Story 1080×1920",1080,1920],
        ["A4 Print 2480×3508",2480,3508],["Thumbnail 1280×720",1280,720]]
        .map(function(p){return '<button data-preset="'+p[1]+"x"+p[2]+'">'+p[0]+"</button>"}).join("")
      +"</div>"
      +'<div class="field"><label>Width (px)</label><input id="m-w" type="number" value="1280" min="16" max="8000"></div>'
      +'<div class="field"><label>Height (px)</label><input id="m-h" type="number" value="800" min="16" max="8000"></div>'
      +'<div class="field"><label>Background</label><select id="m-bg">'
      +'<option value="white">White</option><option value="black">Black</option>'
      +'<option value="transparent">Transparent</option></select></div>'
      +'<div class="field"><label>Color Mode</label><select id="m-mode">'
      +'<option value="RGB">RGB Color</option><option value="CMYK">CMYK Color (Print)</option></select></div>'
      +'<div class="actions"><button id="m-cancel">Cancel</button>'
      +'<button class="primary" id="m-ok">Create</button></div>',function(){
      $$("[data-preset]").forEach(function(b){b.addEventListener("click",function(){
        var parts=b.getAttribute("data-preset").split("x");
        $("#m-w").value=parts[0];$("#m-h").value=parts[1];})});
      $("#m-cancel").onclick=closeModal;
      $("#m-ok").onclick=function(){
        var w=clamp(parseInt($("#m-w").value,10)||1280,16,8000);
        var h=clamp(parseInt($("#m-h").value,10)||800,16,8000);
        mode=$("#m-mode").value;channel="all";
        newDocument(w,h,$("#m-bg").value);closeModal();
        toast("New "+mode+" document "+w+" × "+h);
      };
    });
  },
  "open":function(){$("#file-open").click()},
  "open-layer":function(){$("#file-layer").click()},
  "open-project":function(){$("#file-project").click()},
  "save-project":saveProject,
  "save-png":function(){exportImage("image/png")},
  "save-jpeg":function(){exportImage("image/jpeg")},
  "save-webp":function(){exportImage("image/webp")},
  "save-cmyk":exportCmykTiff,
  "undo":undo,"redo":redo,
  "mode-rgb":function(){setMode("RGB")},
  "mode-cmyk":function(){setMode("CMYK")},
  "image-size":function(){sizeDialog(true)},
  "canvas-size":function(){sizeDialog(false)},
  "rotate-cw":function(){transformAll("cw");snapshot("Rotate 90° CW")},
  "rotate-ccw":function(){transformAll("ccw");snapshot("Rotate 90° CCW")},
  "flip-h":function(){transformAll("flip-h");snapshot("Flip Horizontal")},
  "flip-v":function(){transformAll("flip-v");snapshot("Flip Vertical")},
  "layer-new":function(){
    var L=newLayer();layers.splice(activeIdx+1,0,L);activeIdx++;
    render();snapshot("New Layer");
  },
  "layer-dup":function(){
    var src=active();if(!src)return;
    var L=newLayer(src.name+" copy");
    L.visible=src.visible;L.opacity=src.opacity;L.blend=src.blend;
    L.ctx.drawImage(src.canvas,0,0);
    layers.splice(activeIdx+1,0,L);activeIdx++;
    render();snapshot("Duplicate Layer");
  },
  "layer-delete":function(){
    if(layers.length<=1){toast("A document needs at least one layer");return}
    layers.splice(activeIdx,1);activeIdx=clamp(activeIdx,0,layers.length-1);
    render();snapshot("Delete Layer");
  },
  "layer-up":function(){
    if(activeIdx<layers.length-1){
      var t=layers[activeIdx];layers[activeIdx]=layers[activeIdx+1];layers[activeIdx+1]=t;
      activeIdx++;render();snapshot("Bring Forward");
    }
  },
  "layer-down":function(){
    if(activeIdx>0){
      var t=layers[activeIdx];layers[activeIdx]=layers[activeIdx-1];layers[activeIdx-1]=t;
      activeIdx--;render();snapshot("Send Backward");
    }
  },
  "layer-merge":function(){
    if(activeIdx===0){toast("No layer below to merge with");return}
    var top=layers[activeIdx],below=layers[activeIdx-1];
    below.ctx.save();below.ctx.globalAlpha=top.opacity;
    below.ctx.globalCompositeOperation=top.blend;
    below.ctx.drawImage(top.canvas,0,0);below.ctx.restore();
    layers.splice(activeIdx,1);activeIdx--;
    render();snapshot("Merge Down");
  },
  "flatten":function(){
    var flat=composite(),L=newLayer("Background");
    L.ctx.fillStyle="#fff";L.ctx.fillRect(0,0,W,H);L.ctx.drawImage(flat,0,0);
    layers=[L];activeIdx=0;render();snapshot("Flatten Image");
  },
  "fill-fg":function(){
    var L=active();L.ctx.save();clipToSelection(L.ctx);
    L.ctx.globalAlpha=brushOpacity();L.ctx.fillStyle=fgCss();
    L.ctx.fillRect(0,0,W,H);L.ctx.restore();render();snapshot("Fill");
  },
  "clear-sel":function(){
    var L=active();
    if(selection)L.ctx.clearRect(selection.x,selection.y,selection.w,selection.h);
    else L.ctx.clearRect(0,0,W,H);
    render();snapshot("Clear");
  },
  "select-all":function(){selection={x:0,y:0,w:W,h:H};drawOverlay()},
  "deselect":function(){selection=null;drawOverlay()},
  "zoom-in":function(){zoom=clamp(zoom*1.25,0.05,8);render()},
  "zoom-out":function(){zoom=clamp(zoom*0.8,0.05,8);render()},
  "zoom-fit":fitZoom,
  "zoom-100":function(){zoom=1;render()},
  "toggle-grid":function(){showGrid=!showGrid;drawOverlay()}
};
function sizeDialog(scaleContent){
  showModal("<h2>"+(scaleContent?"Image Size":"Canvas Size")+"</h2>"
    +'<div class="field"><label>Width (px)</label><input id="m-w" type="number" value="'+W+'" min="16" max="8000"></div>'
    +'<div class="field"><label>Height (px)</label><input id="m-h" type="number" value="'+H+'" min="16" max="8000"></div>'
    +'<div class="actions"><button id="m-cancel">Cancel</button>'
    +'<button class="primary" id="m-ok">Apply</button></div>',function(){
    $("#m-cancel").onclick=closeModal;
    $("#m-ok").onclick=function(){
      var w=clamp(parseInt($("#m-w").value,10)||W,16,8000);
      var h=clamp(parseInt($("#m-h").value,10)||H,16,8000);
      resizeDocument(w,h,scaleContent);closeModal();
      snapshot(scaleContent?"Image Size":"Canvas Size");
    };
  });
}
document.addEventListener("click",function(e){
  var btn=e.target.closest("[data-act]");
  if(btn&&ACTIONS[btn.getAttribute("data-act")])ACTIONS[btn.getAttribute("data-act")]();
  var menu=e.target.closest(".menu");
  $$(".menu").forEach(function(m){if(m!==menu)m.classList.remove("open")});
  if(menu&&e.target.parentElement===menu)menu.classList.toggle("open");
  if(btn)$$(".menu").forEach(function(m){m.classList.remove("open")});
});

/* ---------------- Keyboard ---------------- */
var KEYS={v:"move",m:"marquee",l:"lasso",c:"crop",i:"eyedropper",b:"brush",n:"pencil",
  e:"eraser",s:"clone",g:"gradient",u:"bucket",r:"blur-tool",t:"text",q:"rect",o:"ellipse",
  w:"line",h:"hand",z:"zoom"};
document.addEventListener("keydown",function(e){
  if(/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))return;
  var k=e.key.toLowerCase();
  if((e.ctrlKey||e.metaKey)&&k==="z"){e.preventDefault();e.shiftKey?redo():undo();return}
  if((e.ctrlKey||e.metaKey)&&k==="y"){e.preventDefault();redo();return}
  if((e.ctrlKey||e.metaKey)&&k==="s"){e.preventDefault();exportImage("image/png");return}
  if((e.ctrlKey||e.metaKey)&&k==="o"){e.preventDefault();$("#file-open").click();return}
  if((e.ctrlKey||e.metaKey)&&e.shiftKey&&k==="n"){e.preventDefault();ACTIONS["layer-new"]();return}
  if((e.ctrlKey||e.metaKey)&&k==="n"){e.preventDefault();ACTIONS["new"]();return}
  if((e.ctrlKey||e.metaKey)&&k==="j"){e.preventDefault();ACTIONS["layer-dup"]();return}
  if((e.ctrlKey||e.metaKey)&&k==="a"){e.preventDefault();ACTIONS["select-all"]();return}
  if((e.ctrlKey||e.metaKey)&&k==="d"){e.preventDefault();ACTIONS["deselect"]();return}
  if(k==="delete"||k==="backspace"){ACTIONS["clear-sel"]();return}
  if(k==="x"){swapColors();return}
  if(k==="d"){fg={r:0,g:0,b:0};bg={r:255,g:255,b:255};syncColorUI();return}
  if(k==="["){$("#opt-size").value=Math.max(1,brushSize()-4);
    $("#opt-size-out").textContent=$("#opt-size").value+" px";return}
  if(k==="]"){$("#opt-size").value=Math.min(300,brushSize()+4);
    $("#opt-size-out").textContent=$("#opt-size").value+" px";return}
  if(k==="+"||k==="="){ACTIONS["zoom-in"]();return}
  if(k==="-"){ACTIONS["zoom-out"]();return}
  if(KEYS[k])setTool(KEYS[k]);
});

/* ---------------- Init: starter artwork ---------------- */
function starterArt(){
  var base=newLayer("Background");
  var g=base.ctx.createLinearGradient(0,0,W,H);
  g.addColorStop(0,"#001e36");g.addColorStop(0.55,"#0d4d7a");g.addColorStop(1,"#31a8ff");
  base.ctx.fillStyle=g;base.ctx.fillRect(0,0,W,H);
  for(var i=0;i<130;i++){
    base.ctx.fillStyle="rgba(255,255,255,"+(Math.random()*0.8+0.15)+")";
    base.ctx.beginPath();
    base.ctx.arc(Math.random()*W,Math.random()*H*0.75,Math.random()*2.2+0.4,0,7);base.ctx.fill();
  }
  var glow=base.ctx.createRadialGradient(W*0.78,H*0.26,10,W*0.78,H*0.26,240);
  glow.addColorStop(0,"rgba(255,240,200,0.95)");glow.addColorStop(0.25,"rgba(255,214,120,0.55)");
  glow.addColorStop(1,"rgba(255,214,120,0)");
  base.ctx.fillStyle=glow;base.ctx.fillRect(0,0,W,H);
  base.ctx.fillStyle="#fff3cf";
  base.ctx.beginPath();base.ctx.arc(W*0.78,H*0.26,58,0,7);base.ctx.fill();
  base.ctx.fillStyle="rgba(3,24,43,0.9)";
  base.ctx.beginPath();base.ctx.moveTo(0,H);
  base.ctx.lineTo(W*0.22,H*0.58);base.ctx.lineTo(W*0.42,H*0.78);
  base.ctx.lineTo(W*0.62,H*0.5);base.ctx.lineTo(W*0.84,H*0.8);base.ctx.lineTo(W,H*0.64);
  base.ctx.lineTo(W,H);base.ctx.closePath();base.ctx.fill();
  layers=[base];
  var title=newLayer("Title");
  title.ctx.font="bold 92px Arial";title.ctx.fillStyle="#ffffff";
  title.ctx.shadowColor="rgba(0,0,0,0.55)";title.ctx.shadowBlur=18;title.ctx.shadowOffsetY=5;
  title.ctx.fillText("PhotoStudio Pro",64,150);
  title.ctx.shadowBlur=0;title.ctx.font="34px Arial";title.ctx.fillStyle="#bfe6ff";
  title.ctx.fillText("Layers · Brushes · Filters · RGB + CMYK — start editing!",68,205);
  layers.push(title);activeIdx=1;
}
buildToolbar();
setTool("brush");
syncColorUI();
starterArt();
fitZoom();
snapshot("Open Document");
setTimeout(fitZoom,60);
window.addEventListener("resize",function(){render()});
toast("Welcome to PhotoStudio Pro — press B for brush, Ctrl+O to open a photo");

/* ---------------- V2: upload-first, quick adjust, CMYK adjust ---------------- */
var originalPhoto=null,adjustBase=null,adjustBaseLayer=null;
function hideUpload(){$("#upload-overlay").classList.add("hidden")}
function rememberOriginal(){
  originalPhoto=composite();adjustBase=null;
}
/* Wrap document entry points */
var _newDocument=newDocument;
newDocument=function(w,h,bg){_newDocument(w,h,bg);hideUpload();rememberOriginal()};
var _loadImageFile=loadImageFile;
loadImageFile=function(file,asLayer){
  _loadImageFile(file,asLayer);hideUpload();
  setTimeout(rememberOriginal,600);
};
ACTIONS["new"]= (function(orig){return function(){orig()}})(ACTIONS["new"]);
/* Drag & drop + paste */
["dragover","drop"].forEach(function(ev){
  document.addEventListener(ev,function(e){e.preventDefault()});
});
document.addEventListener("drop",function(e){
  var f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];
  if(f&&f.type.indexOf("image/")===0)loadImageFile(f,false);
});
document.addEventListener("paste",function(e){
  var items=(e.clipboardData||{}).items||[];
  for(var i=0;i<items.length;i++){
    if(items[i].type.indexOf("image/")===0){loadImageFile(items[i].getAsFile(),false);break}
  }
});
/* Mobile tabs */
$$("#mobile-tabs [data-tab]").forEach(function(b){
  b.addEventListener("click",function(){
    var tab=b.getAttribute("data-tab");
    if(tab==="tools"){$("#toolbar").classList.toggle("open");$("#panels").classList.remove("open")}
    if(tab==="adjust"){$("#panels").classList.toggle("open");$("#toolbar").classList.remove("open")}
  });
});
/* Quick + CMYK sliders with live preview */
var quickState={brightness:0,contrast:0,saturation:0,sharpness:0,warmth:0};
var cmykState={c:0,m:0,y:0,k:0};
function ensureAdjustBase(){
  var L=active();if(!L)return false;
  if(adjustBaseLayer!==L||!adjustBase){
    adjustBase=makeCanvas(W,H);
    adjustBase.getContext("2d").drawImage(L.canvas,0,0);
    adjustBaseLayer=L;
  }
  return true;
}
function applyLiveAdjust(){
  if(!ensureAdjustBase())return;
  var L=active(),ctx=L.ctx;
  ctx.clearRect(0,0,W,H);ctx.drawImage(adjustBase,0,0);
  var img=ctx.getImageData(0,0,W,H),d=img.data;
  var br=quickState.brightness*2.55,ct=quickState.contrast/100;
  var f=(259*(ct*255+255))/(255*(259-ct*255));
  var sat=1+quickState.saturation/100,warm=quickState.warmth;
  for(var i=0;i<d.length;i+=4){
    if(d[i+3]===0)continue;
    var r=f*(d[i]-128)+128+br+warm, g=f*(d[i+1]-128)+128+br, b=f*(d[i+2]-128)+128+br-warm;
    var gray=0.299*r+0.587*g+0.114*b;
    r=gray+(r-gray)*sat;g=gray+(g-gray)*sat;b=gray+(b-gray)*sat;
    if(cmykState.c||cmykState.m||cmykState.y||cmykState.k||curvesActive()){
      var cm=rgbToCmyk({r:clamp(r,0,255),g:clamp(g,0,255),b:clamp(b,0,255)});
      cm.c=clamp(curveLUT("c",cm.c)+cmykState.c,0,100);
      cm.m=clamp(curveLUT("m",cm.m)+cmykState.m,0,100);
      cm.y=clamp(curveLUT("y",cm.y)+cmykState.y,0,100);
      cm.k=clamp(curveLUT("k",cm.k)+cmykState.k,0,100);
      var rgb=cmykToRgb(cm);r=rgb.r;g=rgb.g;b=rgb.b;
      if(curveNonIdentity("rgb")){
        r=curveLUT("rgb",r/255*100)/100*255;
        g=curveLUT("rgb",g/255*100)/100*255;
        b=curveLUT("rgb",b/255*100)/100*255;
      }
    }
    d[i]=clamp(r,0,255);d[i+1]=clamp(g,0,255);d[i+2]=clamp(b,0,255);
  }
  ctx.putImageData(img,0,0);
  if(quickState.sharpness>0){
    var amt=quickState.sharpness/100;
    convolution([0,-amt,0,-amt,1+4*amt,-amt,0,-amt,0],1,0);
  }
  render();
}
function buildAdjustSliders(containerId,defs,state){
  var box=$(containerId);if(!box)return;box.innerHTML="";
  defs.forEach(function(def){
    var row=document.createElement("div");row.className="slider-row";
    row.style.gridTemplateColumns="86px 1fr 40px";
    row.innerHTML="<b>"+def[1]+"</b>";
    var input=document.createElement("input");
    input.type="range";input.min=-100;input.max=100;input.value=0;
    input.setAttribute("data-adj-key",def[0]);
    var out=document.createElement("output");out.textContent="0";
    input.addEventListener("input",function(){
      state[def[0]]=parseInt(input.value,10);out.textContent=input.value;applyLiveAdjust();
    });
    row.appendChild(input);row.appendChild(out);box.appendChild(row);
  });
}
buildAdjustSliders("#quick-sliders",
  [["brightness","Brightness"],["contrast","Contrast"],["saturation","Saturation"],
   ["sharpness","Sharpness"],["warmth","Warmth"]],quickState);
/* CMYK uses Curves, not sliders (Aounff, 2026-12-21) */
function resetAdjust(which){
  if(which==="quick"||which==="all"){
    Object.keys(quickState).forEach(function(k){quickState[k]=0});
    $$("#quick-sliders input").forEach(function(i){i.value=0;i.nextSibling.textContent="0"});
  }
  if(which==="cmyk"||which==="all"){
    Object.keys(cmykState).forEach(function(k){cmykState[k]=0});
    resetAllCurves();
    $$("#cmyk-adjust-sliders input").forEach(function(i){i.value=0;i.nextSibling.textContent="0"});
  }
  applyLiveAdjust();
}
function commitAdjust(label){
  adjustBase=null;adjustBaseLayer=null;resetAdjustSilent();render();snapshot(label);
}
function resetAdjustSilent(){
  Object.keys(quickState).forEach(function(k){quickState[k]=0});
  Object.keys(cmykState).forEach(function(k){cmykState[k]=0});
  resetAllCurves();
  $$("#quick-sliders input,#cmyk-adjust-sliders input").forEach(function(i){
    i.value=0;i.nextSibling.textContent="0"});
}
$("#quick-apply").addEventListener("click",function(){commitAdjust("Quick Adjust");toast("Adjustment applied ✓")});
$("#cmyk-apply").addEventListener("click",function(){commitAdjust("CMYK Adjustment");toast("CMYK adjustment applied ✓")});
$("#quick-reset").addEventListener("click",function(){resetAdjust("quick")});
$("#cmyk-reset").addEventListener("click",function(){resetAdjust("cmyk")});
/* Presets */
var PRESETS={
  original:{},vivid:{saturation:45,contrast:18,brightness:4,sharpness:25},
  warm:{warmth:26,saturation:18,brightness:6},cool:{warmth:-26,saturation:12,contrast:8},
  bw:{saturation:-100,contrast:22},vintage:{warmth:20,saturation:-28,contrast:-12,brightness:10},
  hdr:{contrast:34,saturation:30,sharpness:45,brightness:2},
  print:{c:4,m:2,y:-2,k:6,contrast:10,sharpness:20}
};
$$("#presets [data-preset]").forEach(function(b){
  b.addEventListener("click",function(){
    var name=b.getAttribute("data-preset"),preset=PRESETS[name]||{};
    resetAdjustSilent();
    Object.keys(preset).forEach(function(k){
      if(k in quickState)quickState[k]=preset[k];
      if(k in cmykState)cmykState[k]=preset[k];
    });
    $$("#quick-sliders input,#cmyk-adjust-sliders input").forEach(function(i){
      var key=i.getAttribute("data-adj-key");
      var v=(key in quickState)?quickState[key]:cmykState[key];
      i.value=v;i.nextSibling.textContent=v;
    });
    if(name==="print")setMode("CMYK");
    applyLiveAdjust();
    toast("Preset: "+name+" — Apply dabao to save it");
  });
});
/* Auto enhance + white background removal + before/after */
$("#auto-enhance").addEventListener("click",function(){
  resetAdjustSilent();
  quickState.brightness=6;quickState.contrast=20;quickState.saturation=24;quickState.sharpness=30;
  $$("#quick-sliders input").forEach(function(i){
    var v=quickState[i.getAttribute("data-adj-key")];i.value=v;i.nextSibling.textContent=v});
  applyLiveAdjust();commitAdjust("Auto Enhance");toast("✨ Auto enhanced");
});
$("#bg-remove").addEventListener("click",function(){
  mapPixels(function(r,g,b,a){
    var dist=Math.max(255-r,255-g,255-b);
    var alpha=clamp(dist*4,0,255);
    return[r,g,b,Math.min(a,alpha)];
  });
  snapshot("Remove White Background");toast("White background removed — PNG mein transparent save hoga");
});
var baBtn=$("#before-after");
function showBefore(on){
  if(!originalPhoto){toast("Pehle photo upload karo");return}
  if(on){dctx.clearRect(0,0,W,H);dctx.drawImage(originalPhoto,0,0,W,H)}
  else render();
}
baBtn.addEventListener("pointerdown",function(){showBefore(true)});
["pointerup","pointerleave","pointercancel"].forEach(function(ev){
  baBtn.addEventListener(ev,function(){showBefore(false)});
});
/* Starter art stays behind upload screen; remember it as original */
rememberOriginal();


/* ---------------- CMYK Curves (Photoshop-style, no sliders) ---------------- */
var CURVE_COLORS={c:"#00b7eb",m:"#ec008c",y:"#ffd200",k:"#e8e8e8",rgb:"#31a8ff"};
var curves={},curveChannel="c",curveDragIdx=-1;
["c","m","y","k","rgb"].forEach(function(ch){curves[ch]=[{x:0,y:0},{x:100,y:100}]});
function curveNonIdentity(ch){
  var pts=curves[ch];
  return pts.length>2||pts[0].y!==0||pts[pts.length-1].y!==100;
}
function curvesActive(){
  return ["c","m","y","k","rgb"].some(curveNonIdentity);
}
function resetAllCurves(){
  ["c","m","y","k","rgb"].forEach(function(ch){curves[ch]=[{x:0,y:0},{x:100,y:100}]});
  drawCurve();
}
function curveLUT(ch,input){
  var pts=curves[ch].slice().sort(function(a,b){return a.x-b.x});
  input=clamp(input,0,100);
  if(input<=pts[0].x)return pts[0].y;
  if(input>=pts[pts.length-1].x)return pts[pts.length-1].y;
  for(var i=0;i<pts.length-1;i++){
    var a=pts[i],b=pts[i+1];
    if(input>=a.x&&input<=b.x){
      var t=(input-a.x)/Math.max(0.0001,b.x-a.x);
      /* smoothstep easing between points for a Photoshop-like curve */
      var s=t*t*(3-2*t);
      return a.y+(b.y-a.y)*s;
    }
  }
  return input;
}
var curveCanvas=$("#curve-canvas"),curveCtx=curveCanvas.getContext("2d");
function curveToPx(pt){
  var s=curveCanvas.width;
  return{x:pt.x/100*s,y:s-pt.y/100*s};
}
function drawCurve(){
  if(!curveCtx)return;
  var s=curveCanvas.width,ctx=curveCtx;
  ctx.clearRect(0,0,s,s);
  ctx.fillStyle="#1a1a1a";ctx.fillRect(0,0,s,s);
  /* histogram of active layer channel */
  try{
    var L=active();
    if(L){
      var small=makeCanvas(80,80),sctx=small.getContext("2d");
      sctx.drawImage(L.canvas,0,0,80,80);
      var d=sctx.getImageData(0,0,80,80).data,bins=new Array(50).fill(0),maxBin=1;
      for(var i=0;i<d.length;i+=4){
        if(d[i+3]===0)continue;
        var v;
        if(curveChannel==="rgb")v=(0.299*d[i]+0.587*d[i+1]+0.114*d[i+2])/255*100;
        else v=rgbToCmyk({r:d[i],g:d[i+1],b:d[i+2]})[curveChannel];
        var bin=clamp(Math.floor(v/2),0,49);bins[bin]++;if(bins[bin]>maxBin)maxBin=bins[bin];
      }
      ctx.fillStyle="rgba(255,255,255,0.16)";
      bins.forEach(function(count,bi){
        var h=count/maxBin*s*0.92;
        ctx.fillRect(bi/50*s,s-h,s/50,h);
      });
    }
  }catch(e){}
  ctx.strokeStyle="#3a3a3a";ctx.lineWidth=1;
  for(var g=1;g<4;g++){
    ctx.beginPath();ctx.moveTo(s*g/4,0);ctx.lineTo(s*g/4,s);ctx.stroke();
    ctx.beginPath();ctx.moveTo(0,s*g/4);ctx.lineTo(s,s*g/4);ctx.stroke();
  }
  ctx.strokeStyle="#555";ctx.setLineDash([4,4]);
  ctx.beginPath();ctx.moveTo(0,s);ctx.lineTo(s,0);ctx.stroke();ctx.setLineDash([]);
  /* other channels faint */
  ["c","m","y","k","rgb"].forEach(function(ch){
    if(ch===curveChannel||!curveNonIdentity(ch))return;
    ctx.strokeStyle=CURVE_COLORS[ch];ctx.globalAlpha=0.35;ctx.lineWidth=1.5;
    ctx.beginPath();
    for(var x=0;x<=100;x+=2){
      var px=x/100*s,py=s-curveLUT(ch,x)/100*s;
      x===0?ctx.moveTo(px,py):ctx.lineTo(px,py);
    }
    ctx.stroke();ctx.globalAlpha=1;
  });
  /* active curve */
  ctx.strokeStyle=CURVE_COLORS[curveChannel];ctx.lineWidth=2.6;
  ctx.beginPath();
  for(var x2=0;x2<=100;x2+=1){
    var px2=x2/100*s,py2=s-curveLUT(curveChannel,x2)/100*s;
    x2===0?ctx.moveTo(px2,py2):ctx.lineTo(px2,py2);
  }
  ctx.stroke();
  curves[curveChannel].forEach(function(pt){
    var p=curveToPx(pt);
    ctx.fillStyle="#fff";ctx.strokeStyle=CURVE_COLORS[curveChannel];ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(p.x,p.y,6,0,7);ctx.fill();ctx.stroke();
  });
  var mid=Math.round(curveLUT(curveChannel,50));
  $("#curve-readout").textContent=curveChannel.toUpperCase()+" curve · Input 50% → Output "+mid+"%";
}
function curveEventPoint(e){
  var r=curveCanvas.getBoundingClientRect();
  return{
    x:clamp((e.clientX-r.left)/r.width*100,0,100),
    y:clamp(100-(e.clientY-r.top)/r.height*100,0,100)
  };
}
curveCanvas.addEventListener("pointerdown",function(e){
  var pt=curveEventPoint(e),pts=curves[curveChannel];
  curveDragIdx=-1;
  for(var i=0;i<pts.length;i++){
    if(Math.hypot(pts[i].x-pt.x,pts[i].y-pt.y)<6){curveDragIdx=i;break}
  }
  if(curveDragIdx===-1){
    pts.push({x:Math.round(pt.x),y:Math.round(pt.y)});
    pts.sort(function(a,b){return a.x-b.x});
    curveDragIdx=pts.findIndex(function(p){return Math.abs(p.x-pt.x)<1&&Math.abs(p.y-pt.y)<1});
  }
  curveCanvas.setPointerCapture(e.pointerId);
  drawCurve();applyLiveAdjust();
});
curveCanvas.addEventListener("pointermove",function(e){
  if(curveDragIdx<0)return;
  var pt=curveEventPoint(e),pts=curves[curveChannel];
  var isFirst=curveDragIdx===0,isLast=curveDragIdx===pts.length-1;
  if(isFirst)pt.x=0;
  if(isLast)pt.x=100;
  if(!isFirst&&!isLast){
    pt.x=clamp(pt.x,pts[curveDragIdx-1].x+1,pts[curveDragIdx+1].x-1);
  }
  pts[curveDragIdx]={x:Math.round(pt.x),y:Math.round(pt.y)};
  drawCurve();applyLiveAdjust();
});
["pointerup","pointercancel"].forEach(function(ev){
  curveCanvas.addEventListener(ev,function(){curveDragIdx=-1});
});
curveCanvas.addEventListener("dblclick",function(e){
  var pt=curveEventPoint(e),pts=curves[curveChannel];
  for(var i=1;i<pts.length-1;i++){
    if(Math.hypot(pts[i].x-pt.x,pts[i].y-pt.y)<6){
      pts.splice(i,1);drawCurve();applyLiveAdjust();toast("Curve point deleted");return;
    }
  }
});
$$("#curve-channels button").forEach(function(b){
  b.addEventListener("click",function(){
    curveChannel=b.getAttribute("data-curve-ch");
    $$("#curve-channels button").forEach(function(x){x.classList.toggle("active",x===b)});
    drawCurve();
  });
});
$("#curve-reset-one").addEventListener("click",function(){
  curves[curveChannel]=[{x:0,y:0},{x:100,y:100}];
  drawCurve();applyLiveAdjust();
});
drawCurve();

})();
