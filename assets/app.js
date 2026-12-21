(function(){
  var data = window.BABU_DATA || [], cats = window.BABU_CATS || {};
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  function norm(s){return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")}
  function matches(item,q){
    if(!q) return true;
    var hay = norm([item.title,item.urdu,item.desc,(item.tags||[]).join(" "),(cats[item.cat]||{}).name,item.type].join(" "));
    return norm(q).split(/\s+/).filter(Boolean).every(function(w){return hay.indexOf(w)>-1});
  }
  function card(item){
    var c = cats[item.cat]||{};
    return '<article class="card" data-id="'+item.id+'" tabindex="0" role="button" aria-label="'+esc(item.title)+'">'
      +'<div class="top"><span class="badge">'+esc(c.name||item.cat)+'</span><span class="mins">'+esc(item.type)+' · '+esc(item.mins)+'</span></div>'
      +'<div class="urdu" dir="rtl" lang="ur">'+esc(item.urdu)+'</div>'
      +'<h3>'+esc(item.title)+'</h3><p>'+esc(item.desc)+'</p>'
      +'<span class="watch">▶ Video dekhein</span></article>';
  }
  function render(el,items){
    if(!el) return;
    el.innerHTML = items.length ? items.map(card).join("")
      : '<div class="empty">😔 Kuch nahi mila. Koi aur lafz likh kar try karein — maslan "Musa", "khwab" ya "sabr".</div>';
    el.querySelectorAll(".card").forEach(function(n){
      function open(){showModal(n.getAttribute("data-id"))}
      n.addEventListener("click",open);
      n.addEventListener("keydown",function(e){if(e.key==="Enter")open()});
    });
  }
  // Modal
  var modal=document.createElement("div"); modal.className="modal"; modal.id="modal";
  modal.innerHTML='<div class="box"><button class="x" aria-label="Band karein">✕</button><div class="mbody"></div></div>';
  document.body.appendChild(modal);
  modal.addEventListener("click",function(e){if(e.target===modal||e.target.classList.contains("x"))modal.classList.remove("open")});
  document.addEventListener("keydown",function(e){
    if(e.key==="Escape")modal.classList.remove("open");
    if(e.key==="/" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)){
      var i=document.querySelector(".bigsearch input,.hsearch input"); if(i){e.preventDefault();i.focus()}
    }
  });
  function showModal(id){
    var item=data.find(function(d){return d.id===id}); if(!item)return;
    var c=cats[item.cat]||{};
    modal.querySelector(".mbody").innerHTML=
      '<span class="badge">'+esc(c.name||"")+' · '+esc(item.type)+'</span>'
      +'<div class="urdu" dir="rtl" lang="ur">'+esc(item.urdu)+'</div>'
      +'<h3>'+esc(item.title)+'</h3><p>'+esc(item.desc)+'</p>'
      +'<p><a class="btn" href="'+esc(item.url)+'" target="_blank" rel="noopener">▶ YouTube par dekhein</a></p>';
    modal.classList.add("open");
  }
  window.BabuSearch={render:render,matches:matches,data:data,cats:cats,card:card};

  // Category pages + home featured
  document.querySelectorAll("[data-cat-grid]").forEach(function(el){
    var cat=el.getAttribute("data-cat-grid");
    render(el,data.filter(function(d){return d.cat===cat}));
  });
  var feat=document.querySelector("[data-featured]");
  if(feat) render(feat,data.slice(0,8));
  var longs=document.querySelector("[data-longs]");
  if(longs) render(longs,data.filter(function(d){return d.type==="Long Video"}));
  var shorts=document.querySelector("[data-shorts]");
  if(shorts) render(shorts,data.filter(function(d){return d.type==="Short"}));

  // Search page
  var sInput=document.getElementById("search-input"), sGrid=document.getElementById("search-results"),
      sCount=document.getElementById("search-count"), chipWrap=document.getElementById("search-chips");
  if(sInput&&sGrid){
    var activeCat="all";
    var params=new URLSearchParams(location.search);
    sInput.value=params.get("q")||"";
    if(chipWrap){
      var all=[["all","Sab Kuch"]].concat(Object.keys(cats).map(function(k){return[k,cats[k].name]}));
      chipWrap.innerHTML=all.map(function(c){return '<button class="chip'+(c[0]==="all"?" on":"")+'" data-cat="'+c[0]+'">'+esc(c[1])+'</button>'}).join("");
      chipWrap.querySelectorAll(".chip").forEach(function(ch){
        ch.addEventListener("click",function(){
          chipWrap.querySelectorAll(".chip").forEach(function(x){x.classList.remove("on")});
          ch.classList.add("on"); activeCat=ch.getAttribute("data-cat"); run();
        });
      });
    }
    function run(){
      var q=sInput.value.trim();
      var items=data.filter(function(d){return (activeCat==="all"||d.cat===activeCat)&&matches(d,q)});
      render(sGrid,items);
      if(sCount)sCount.textContent=items.length+" result"+(items.length===1?"":"s")+(q?' — "'+q+'" ke liye':"");
      var u=new URL(location.href); if(q)u.searchParams.set("q",q);else u.searchParams.delete("q");
      history.replaceState(null,"",u);
    }
    sInput.addEventListener("input",run); run(); sInput.focus();
  }
  // Home live search preview
  var hInput=document.getElementById("home-search"), hGrid=document.getElementById("home-results"), hHead=document.getElementById("home-results-head");
  if(hInput&&hGrid){
    hInput.addEventListener("input",function(){
      var q=hInput.value.trim();
      if(!q){hGrid.innerHTML="";if(hHead)hHead.style.display="none";return}
      if(hHead)hHead.style.display="";
      render(hGrid,data.filter(function(d){return matches(d,q)}).slice(0,8));
    });
    document.querySelectorAll("[data-suggest]").forEach(function(ch){
      ch.addEventListener("click",function(){hInput.value=ch.getAttribute("data-suggest");hInput.dispatchEvent(new Event("input"));hInput.focus()});
    });
  }
})();
