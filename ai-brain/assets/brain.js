(function(){
"use strict";
function $(s,r){return (r||document).querySelector(s)}
function $$(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
var store={
  get:function(k,d){try{var v=localStorage.getItem("neuromind."+k);return v?JSON.parse(v):d}catch(e){return d}},
  set:function(k,v){try{localStorage.setItem("neuromind."+k,JSON.stringify(v))}catch(e){}}
};
window.NeuroMind={store:store,esc:esc};

/* ---------- Neural network canvas ---------- */
var cv=$("#net");
if(cv){
  var ctx=cv.getContext("2d"),pts=[],W,H;
  function size(){W=cv.width=cv.offsetWidth;H=cv.height=cv.offsetHeight;
    pts=[];var n=Math.min(90,Math.floor(W/14));
    for(var i=0;i<n;i++)pts.push({x:Math.random()*W,y:Math.random()*H,vx:(Math.random()-.5)*.45,vy:(Math.random()-.5)*.45});}
  size();addEventListener("resize",size);
  (function tick(){
    ctx.clearRect(0,0,W,H);
    pts.forEach(function(p){p.x+=p.vx;p.y+=p.vy;
      if(p.x<0||p.x>W)p.vx*=-1;if(p.y<0||p.y>H)p.vy*=-1;});
    for(var i=0;i<pts.length;i++)for(var j=i+1;j<pts.length;j++){
      var a=pts[i],b=pts[j],dx=a.x-b.x,dy=a.y-b.y,d=dx*dx+dy*dy;
      if(d<15000){ctx.strokeStyle="rgba(99,140,255,"+(0.35-d/45000)+")";ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}}
    pts.forEach(function(p){ctx.fillStyle="#7dd3fc";ctx.beginPath();ctx.arc(p.x,p.y,2,0,7);ctx.fill();});
    requestAnimationFrame(tick);
  })();
}

/* ---------- Knowledge base for the assistant & search ---------- */
var KB=[
 {t:"What is NeuroMind?",b:"NeuroMind is your AI second brain in the browser: an assistant, smart notes, a task manager, focus tools and universal search. Everything is saved privately on your own device."},
 {t:"How do notes work?",b:"Open the Notes page, write a title and text, add tags, and save. Notes live in your browser storage and can be searched instantly from Notes, Search, or by asking the assistant."},
 {t:"How do tasks work?",b:"On the Tasks page you can add tasks with priority and due date, tick them off, and watch your progress bar grow. You can also tell the assistant: add task buy milk."},
 {t:"Focus timer",b:"The Tools page has a Pomodoro focus timer: 25 minutes of deep work, then a short break. It helps your brain stay sharp."},
 {t:"Summarizer tool",b:"Paste any long text into the Summarizer on the Tools page and it will extract the most important sentences for you."},
 {t:"Idea generator",b:"Stuck? The Idea Generator mixes topics and formats to spark fresh content, business and video ideas."},
 {t:"Privacy",b:"Your notes and tasks never leave this device. There is no account and no server storing your data."},
 {t:"Keyboard shortcut",b:"Press the slash key anywhere to jump straight into search."}
];
window.NeuroMind.KB=KB;

/* ---------- Assistant ---------- */
var chat=$("#chat"),chatForm=$("#chat-form"),chatInput=$("#chat-input");
if(chat&&chatForm){
  function addMsg(who,text,me){
    var d=document.createElement("div");d.className="msg "+(me?"me":"bot");
    d.innerHTML='<span class="who">'+esc(who)+'</span>'+esc(text);
    chat.appendChild(d);chat.scrollTop=chat.scrollHeight;return d;
  }
  addMsg("🧠 NeuroMind","Hello! I am your AI second brain. Ask me anything, or try a command:\n• add task finish the report\n• add note Meeting ideas\n• summarize: paste a long text\n• idea for a video\n• what time is it?");
  function summarize(text){
    var s=text.replace(/\s+/g," ").match(/[^.!?]+[.!?]+/g)||[text];
    if(s.length<=2)return text.trim();
    var freq={};text.toLowerCase().replace(/[^a-z0-9 ]/g,"").split(/\s+/).forEach(function(w){if(w.length>3)freq[w]=(freq[w]||0)+1});
    return s.map(function(x,i){var sc=0;x.toLowerCase().split(/\s+/).forEach(function(w){sc+=freq[w]||0});return{x:x.trim(),sc:sc,i:i}})
      .sort(function(a,b){return b.sc-a.sc}).slice(0,Math.max(2,Math.ceil(s.length/3)))
      .sort(function(a,b){return a.i-b.i}).map(function(o){return o.x}).join(" ");
  }
  var ideaTopics=["AI tools","healthy habits","money basics","history mysteries","space","productivity","cooking hacks","psychology","future technology","life lessons"];
  var ideaFormats=["a 60-second short video","a step-by-step guide","a myth vs fact post","a top 5 list","a story with a twist","a beginner tutorial","a challenge for 7 days"];
  function idea(seed){
    var t=seed||ideaTopics[Math.floor(Math.random()*ideaTopics.length)];
    var f=ideaFormats[Math.floor(Math.random()*ideaFormats.length)];
    return "💡 Idea: Make "+f+" about "+t+".\nHook: \"Nobody talks about this side of "+t+"…\"\nStructure: 1) surprising hook  2) three key points  3) one practical tip  4) a question for the audience.";
  }
  function brain(qRaw){
    var q=qRaw.trim(),low=q.toLowerCase();
    var m;
    if(m=low.match(/^add task[:\s]+(.+)/)){
      var tasks=store.get("tasks",[]);tasks.unshift({id:Date.now(),title:m[1],prio:"medium",due:"",done:false});
      store.set("tasks",tasks);return "✅ Task added: \""+m[1]+"\". See it on the Tasks page.";
    }
    if(m=q.match(/^add note[:\s]+(.+)/i)){
      var notes=store.get("notes",[]);notes.unshift({id:Date.now(),title:m[1],body:"",tags:"quick",at:new Date().toISOString()});
      store.set("notes",notes);return "📝 Note saved: \""+m[1]+"\". Open the Notes page to expand it.";
    }
    if(m=q.match(/^summarize[:\s]+([\s\S]+)/i))return "📌 Summary:\n"+summarize(m[1]);
    if(/idea/.test(low)){var seed=low.replace(/.*idea( for| about)?/,"").trim();return idea(seed||null)}
    if(/time|date|today|day/.test(low))return "🕐 It is "+new Date().toLocaleString(undefined,{weekday:"long",year:"numeric",month:"long",day:"numeric",hour:"numeric",minute:"2-digit"})+".";
    if(m=low.match(/^(?:calculate|calc|what is)\s+([\d\s+\-*/().%]+)\??$/)){
      try{var v=Function("return ("+m[1]+")")();return "🧮 "+m[1].trim()+" = "+v}catch(e){return "I could not calculate that. Try: calculate 25 * 4 + 10"}
    }
    if(/^(hi|hello|hey|salam|assalam)/.test(low))return "Hello! 👋 Great to see you. Want an idea, a summary, or shall I add a task or note for you?";
    if(/thank/.test(low))return "You are welcome! Anything else your brain needs?";
    if(/who are you|your name/.test(low))return "I am NeuroMind, your AI second brain. I remember your notes and tasks, generate ideas, summarize text and help you focus — all inside your browser.";
    if(/joke/.test(low))return "Why did the neural network go to therapy? Too many deep issues. 😄";
    // Search notes + tasks + knowledge
    var words=low.replace(/[^a-z0-9 ]/g,"").split(/\s+/).filter(function(w){return w.length>2});
    function score(text){var s=0,t=text.toLowerCase();words.forEach(function(w){if(t.indexOf(w)>-1)s++});return s}
    var best=null,bestScore=0;
    KB.forEach(function(k){var s=score(k.t+" "+k.b);if(s>bestScore){bestScore=s;best=k.b}});
    store.get("notes",[]).forEach(function(n){var s=score(n.title+" "+n.body+" "+n.tags);
      if(s>bestScore){bestScore=s;best="📝 From your notes — \""+n.title+"\""+(n.body?": "+n.body:"")}});
    store.get("tasks",[]).forEach(function(t){var s=score(t.title);
      if(s>bestScore){bestScore=s;best="✅ From your tasks: \""+t.title+"\" is "+(t.done?"done. Great job!":"still open.")}});
    if(best&&bestScore>0)return best;
    return "🤔 I searched my memory but found nothing on that yet. You can teach me: type \"add note\" followed by the fact, and I will remember it. Or ask me for an idea, a summary, or a calculation.";
  }
  chatForm.addEventListener("submit",function(e){
    e.preventDefault();var q=chatInput.value.trim();if(!q)return;
    addMsg("You",q,true);chatInput.value="";
    var typing=addMsg("🧠 NeuroMind","Thinking…");
    setTimeout(function(){typing.innerHTML='<span class="who">🧠 NeuroMind</span>'+esc(brain(q));chat.scrollTop=chat.scrollHeight},450);
  });
  $$("[data-ask]").forEach(function(ch){ch.addEventListener("click",function(){
    chatInput.value=ch.getAttribute("data-ask");chatForm.dispatchEvent(new Event("submit"));})});
}

/* ---------- Notes ---------- */
var noteForm=$("#note-form"),noteList=$("#note-list"),noteSearch=$("#note-search");
if(noteForm&&noteList){
  function renderNotes(){
    var q=(noteSearch?noteSearch.value:"").toLowerCase();
    var notes=store.get("notes",[]).filter(function(n){
      return !q||(n.title+" "+n.body+" "+n.tags).toLowerCase().indexOf(q)>-1});
    noteList.innerHTML=notes.length?notes.map(function(n){
      return '<div class="note"><h3>'+esc(n.title)+'</h3>'+(n.body?'<p>'+esc(n.body)+'</p>':"")
        +'<div>'+String(n.tags||"").split(",").map(function(t){return t.trim()?'<span class="tag">'+esc(t.trim())+'</span>':""}).join("")
        +'<span class="meta">'+new Date(n.at).toLocaleDateString()+'</span> '
        +'<button class="del" data-del-note="'+n.id+'" title="Delete">🗑</button></div></div>'}).join("")
      :'<div class="empty">No notes yet. Write your first thought above 🧠</div>';
    $$("[data-del-note]",noteList).forEach(function(b){b.addEventListener("click",function(){
      store.set("notes",store.get("notes",[]).filter(function(n){return n.id!=b.getAttribute("data-del-note")}));renderNotes();})});
  }
  noteForm.addEventListener("submit",function(e){e.preventDefault();
    var notes=store.get("notes",[]);
    notes.unshift({id:Date.now(),title:$("#note-title").value.trim(),body:$("#note-body").value.trim(),tags:$("#note-tags").value.trim(),at:new Date().toISOString()});
    store.set("notes",notes);noteForm.reset();renderNotes();});
  if(noteSearch)noteSearch.addEventListener("input",renderNotes);
  renderNotes();
}

/* ---------- Tasks ---------- */
var taskForm=$("#task-form"),taskList=$("#task-list");
if(taskForm&&taskList){
  function renderTasks(){
    var tasks=store.get("tasks",[]);
    var done=tasks.filter(function(t){return t.done}).length;
    var bar=$("#task-progress"),label=$("#task-progress-label");
    if(bar)bar.style.width=(tasks.length?Math.round(done/tasks.length*100):0)+"%";
    if(label)label.textContent=tasks.length?done+" of "+tasks.length+" tasks done ("+Math.round(done/tasks.length*100)+"%)":"No tasks yet";
    taskList.innerHTML=tasks.length?tasks.map(function(t){
      return '<div class="task'+(t.done?" done":"")+'"><input type="checkbox" data-toggle="'+t.id+'"'+(t.done?" checked":"")+'>'
        +'<div style="flex:1"><h3>'+esc(t.title)+'</h3><span class="prio '+esc(t.prio)+'">'+esc(t.prio)+'</span> '
        +(t.due?'<span class="meta">📅 '+esc(t.due)+'</span>':"")+'</div>'
        +'<button class="del" data-del-task="'+t.id+'" title="Delete">🗑</button></div>'}).join("")
      :'<div class="empty">All clear. Add your next mission above 🚀</div>';
    $$("[data-toggle]",taskList).forEach(function(c){c.addEventListener("change",function(){
      var ts=store.get("tasks",[]);ts.forEach(function(t){if(t.id==c.getAttribute("data-toggle"))t.done=c.checked});
      store.set("tasks",ts);renderTasks();})});
    $$("[data-del-task]",taskList).forEach(function(b){b.addEventListener("click",function(){
      store.set("tasks",store.get("tasks",[]).filter(function(t){return t.id!=b.getAttribute("data-del-task")}));renderTasks();})});
  }
  taskForm.addEventListener("submit",function(e){e.preventDefault();
    var tasks=store.get("tasks",[]);
    tasks.unshift({id:Date.now(),title:$("#task-title").value.trim(),prio:$("#task-prio").value,due:$("#task-due").value,done:false});
    store.set("tasks",tasks);taskForm.reset();renderTasks();});
  renderTasks();
}

/* ---------- Tools ---------- */
var sumBtn=$("#sum-btn");
if(sumBtn)sumBtn.addEventListener("click",function(){
  var text=$("#sum-input").value.trim(),out=$("#sum-out");
  if(!text){out.textContent="Paste some text first.";return}
  var s=text.replace(/\s+/g," ").match(/[^.!?]+[.!?]+/g)||[text];
  var freq={};text.toLowerCase().replace(/[^a-z0-9 ]/g,"").split(/\s+/).forEach(function(w){if(w.length>3)freq[w]=(freq[w]||0)+1});
  var picked=s.map(function(x,i){var sc=0;x.toLowerCase().split(/\s+/).forEach(function(w){sc+=freq[w]||0});return{x:x.trim(),sc:sc,i:i}})
    .sort(function(a,b){return b.sc-a.sc}).slice(0,Math.max(2,Math.ceil(s.length/3)))
    .sort(function(a,b){return a.i-b.i}).map(function(o){return o.x}).join(" ");
  out.textContent=picked+"\n\n— "+s.length+" sentences condensed to "+picked.split(/[.!?]+/).filter(Boolean).length+".";
});
var ideaBtn=$("#idea-btn");
if(ideaBtn)ideaBtn.addEventListener("click",function(){
  var topics=["AI tools","healthy habits","money basics","history mysteries","space","productivity","psychology","future technology"];
  var formats=["a 60-second short video","a step-by-step guide","a myth vs fact post","a top 5 list","a story with a twist","a 7-day challenge"];
  var seed=$("#idea-seed").value.trim()||topics[Math.floor(Math.random()*topics.length)];
  $("#idea-out").textContent="💡 Make "+formats[Math.floor(Math.random()*formats.length)]+" about "+seed+".\nHook: \"Nobody talks about this side of "+seed+"…\"\nThen: three key points, one practical tip, and a question for your audience.";
});
var wc=$("#wc-input");
if(wc)wc.addEventListener("input",function(){
  var t=wc.value,words=t.trim()?t.trim().split(/\s+/).length:0;
  $("#wc-out").textContent=words+" words · "+t.length+" characters · "+(t.match(/[.!?]+/g)||[]).length+" sentences · about "+Math.max(1,Math.round(words/200))+" min read";
});
var pwBtn=$("#pw-btn");
if(pwBtn)pwBtn.addEventListener("click",function(){
  var chars="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*?",out="";
  var arr=new Uint32Array(16);crypto.getRandomValues(arr);
  arr.forEach(function(n){out+=chars[n%chars.length]});
  $("#pw-out").textContent=out;
});
/* Pomodoro */
var timerEl=$("#timer");
if(timerEl){
  var total=25*60,left=total,int=null;
  function show(){var m=Math.floor(left/60),s=left%60;timerEl.textContent=(m<10?"0":"")+m+":"+(s<10?"0":"")+s}
  show();
  $("#timer-start").addEventListener("click",function(){
    if(int){clearInterval(int);int=null;this.textContent="▶ Start Focus";return}
    this.textContent="⏸ Pause";
    int=setInterval(function(){left--;if(left<=0){clearInterval(int);int=null;left=total;$("#timer-start").textContent="▶ Start Focus";alert("Focus session complete. Take a break! 🎉")}show()},1000);
  });
  $("#timer-reset").addEventListener("click",function(){clearInterval(int);int=null;left=total;show();$("#timer-start").textContent="▶ Start Focus"});
  $$("[data-mins]").forEach(function(b){b.addEventListener("click",function(){
    total=left=parseInt(b.getAttribute("data-mins"),10)*60;clearInterval(int);int=null;show();$("#timer-start").textContent="▶ Start Focus";})});
}

/* ---------- Universal search ---------- */
var sIn=$("#uni-search"),sOut=$("#uni-results");
if(sIn&&sOut){
  var params=new URLSearchParams(location.search);sIn.value=params.get("q")||"";
  function run(){
    var q=sIn.value.trim().toLowerCase(),res=[];
    if(q){
      KB.forEach(function(k){if((k.t+" "+k.b).toLowerCase().indexOf(q)>-1)res.push({icon:"🧠",t:k.t,b:k.b,href:"assistant.html"})});
      store.get("notes",[]).forEach(function(n){if((n.title+" "+n.body+" "+n.tags).toLowerCase().indexOf(q)>-1)res.push({icon:"📝",t:n.title,b:n.body||"Note",href:"notes.html"})});
      store.get("tasks",[]).forEach(function(t){if(t.title.toLowerCase().indexOf(q)>-1)res.push({icon:"✅",t:t.title,b:(t.done?"Done":"Open")+" · "+t.prio+" priority",href:"tasks.html"})});
      [["AI Assistant","Chat with your second brain","assistant.html"],["Smart Notes","Capture and search thoughts","notes.html"],
       ["Task Manager","Plan and track missions","tasks.html"],["AI Tools","Summarizer, ideas, focus timer","tools.html"]]
       .forEach(function(p){if((p[0]+" "+p[1]).toLowerCase().indexOf(q)>-1)res.push({icon:"📄",t:p[0],b:p[1],href:p[2]})});
    }
    sOut.innerHTML=!q?'<div class="empty">Type above to search your whole brain 🔍</div>'
      :res.length?res.map(function(r){return '<a class="card" href="'+r.href+'"><div class="ic">'+r.icon+'</div><h3>'+esc(r.t)+'</h3><p>'+esc(r.b)+'</p></a>'}).join("")
      :'<div class="empty">Nothing found for "'+esc(q)+'". Try another word, or save it as a note first.</div>';
    var u=new URL(location.href);if(q)u.searchParams.set("q",q);else u.searchParams.delete("q");history.replaceState(null,"",u);
  }
  sIn.addEventListener("input",run);run();sIn.focus();
}
document.addEventListener("keydown",function(e){
  if(e.key==="/"&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){
    var i=$("#uni-search")||$("#chat-input");if(i){e.preventDefault();i.focus()}
  }
});
/* Home counters */
var cN=$("#count-notes"),cT=$("#count-tasks");
if(cN)cN.textContent=store.get("notes",[]).length;
if(cT)cT.textContent=store.get("tasks",[]).filter(function(t){return !t.done}).length;
})();
