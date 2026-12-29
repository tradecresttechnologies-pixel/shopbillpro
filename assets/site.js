/* ============================================================
   TradeCrest website config — SIRF YAHI EK JAGAH EDIT KARNA HAI
   ============================================================ */
var WHATSAPP_NUMBER = "917800766561"; // TradeCrest WhatsApp enquiry number (Vinay, 2026-12-30)
var CONTACT_EMAIL = "tradecresttechnologies@gmail.com";
/* Number khaali hai to saare WhatsApp buttons contact.html#enquiry par jayenge.
   Number dalte hi floating icon + saare WhatsApp buttons wa.me par khulenge. */

(function(){
"use strict";
var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var finePointer = window.matchMedia("(pointer: fine)").matches;

/* ---------- lead helpers: WhatsApp / Gmail / Copy ---------- */
function waLink(text){
  var num = String(WHATSAPP_NUMBER || "").replace(/\D/g, "");
  if (!num) return "contact.html#enquiry";
  return "https://wa.me/" + num + "?text=" + encodeURIComponent(text);
}
function gmailLink(subject, body){
  return "https://mail.google.com/mail/?view=cm&fs=1&to=" + CONTACT_EMAIL +
    "&su=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
}
function mailtoLink(subject, body){
  return "mailto:" + CONTACT_EMAIL + "?subject=" + encodeURIComponent(subject) +
    "&body=" + encodeURIComponent(body);
}
function copyText(text, btn){
  function done(){
    if (!btn) return;
    var label = btn.querySelector("span") || btn, old = label.textContent;
    label.textContent = "Copied";
    setTimeout(function(){ label.textContent = old; }, 1800);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(function(){ fallback(); });
  } else fallback();
  function fallback(){
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta); done();
  }
}
/* Har WhatsApp button (data-wa = ready message) isi ek number se chalega */
document.querySelectorAll("[data-wa]").forEach(function(el){
  el.href = waLink(el.getAttribute("data-wa"));
  if (String(WHATSAPP_NUMBER || "").replace(/\D/g, "")) {
    el.target = "_blank"; el.rel = "noopener";
  }
});

/* ---------- header + mobile menu ---------- */
var header = document.getElementById("header");
function onScroll(){ header.classList.toggle("scrolled", window.scrollY > 24); }
window.addEventListener("scroll", onScroll, {passive:true}); onScroll();
var burger = document.getElementById("burger"), menu = document.getElementById("menu");
burger.addEventListener("click", function(){ menu.classList.toggle("open"); });
menu.addEventListener("click", function(){ menu.classList.remove("open"); });

/* ---------- marquee duplicate ---------- */
var track = document.getElementById("track");
if (track) track.innerHTML += track.innerHTML;

/* ---------- counters ---------- */
document.querySelectorAll("[data-count]").forEach(function(el){
  /* HTML me hi sahi number (196) likha hai taaki Google/no-JS ko "0+" na dikhe.
     Animation sirf halka sa hai aur kabhi 0 se start nahi hoti. */
  var target = +el.dataset.count;
  el.textContent = target;
  if (reduced || !window.gsap) return;
  var obj = {v: Math.max(0, target - 24)};
  gsap.to(obj, {v:target, duration:1.1, ease:"power3.out", delay:.7,
    onUpdate:function(){ el.textContent = Math.round(obj.v); },
    onComplete:function(){ el.textContent = target; }});
});

/* ---------- estimate calculator ---------- */
var service = document.getElementById("service"), pages = document.getElementById("pages"),
    pagesVal = document.getElementById("pagesVal"), amount = document.getElementById("amount"),
    advance = document.getElementById("advance"), balance = document.getElementById("balance"),
    quoteBtn = document.getElementById("quoteBtn"), shown = 9999;
function inr(n){ return "₹" + Math.round(n).toLocaleString("en-IN"); }
function calc(){
  var base = +service.value, p = +pages.value, extra = 0, names = [];
  document.querySelectorAll(".extra-in:checked").forEach(function(c){
    extra += +c.value; names.push(c.parentElement.textContent.replace(/\+₹[\d,]+/,"").trim());
  });
  var total = base + Math.max(0, p - 5) * 800 + extra;
  pagesVal.textContent = p;
  pages.style.setProperty("--fill", ((p - 1) / 19 * 100) + "%");
  if (window.gsap && !reduced) {
    var obj = {v: shown};
    gsap.to(obj, {v: total, duration:.55, ease:"power3.out",
      onUpdate:function(){ amount.textContent = inr(obj.v); }});
  } else { amount.textContent = inr(total); }
  shown = total;
  advance.textContent = inr(Math.ceil(total / 2));
  balance.textContent = inr(total - Math.ceil(total / 2));
  var name = service.options[service.selectedIndex].text.split(" — ")[0];
  var body = "Hello TradeCrest, maine website par estimate calculator use kiya.\n" +
      "Service: " + name + "\nPages/screens: " + p +
      (names.length ? "\nExtras: " + names.join(", ") : "") +
      "\nStarting estimate shown: " + inr(total) +
      "\nPlease final price aur delivery time confirm kar dijiye.";
  var subject = "Project estimate: " + name;
  quoteBtn.href = gmailLink(subject, body);
  var quoteWa = document.getElementById("quoteWa");
  if (quoteWa) {
    quoteWa.href = waLink(body);
    if (String(WHATSAPP_NUMBER || "").replace(/\D/g, "")) { quoteWa.target = "_blank"; quoteWa.rel = "noopener"; }
  }
  var quoteMailto = document.getElementById("quoteMailto");
  if (quoteMailto) quoteMailto.href = mailtoLink(subject, body);
  var quoteCopy = document.getElementById("quoteCopy");
  if (quoteCopy) quoteCopy.onclick = function(){ copyText(subject + "\n\n" + body, quoteCopy); };
}
if (service && pages) { [service, pages].forEach(function(el){ el.addEventListener("input", calc); });
document.querySelectorAll(".extra-in").forEach(function(c){ c.addEventListener("change", calc); });
calc(); }

/* ---------- FAQ accordion ---------- */
document.querySelectorAll(".faq").forEach(function(f){
  var btn = f.querySelector("button"), ans = f.querySelector(".ans");
  btn.addEventListener("click", function(){
    var open = f.classList.contains("open");
    document.querySelectorAll(".faq.open").forEach(function(x){
      x.classList.remove("open"); x.querySelector(".ans").style.maxHeight = "0px";
    });
    if (!open) { f.classList.add("open"); ans.style.maxHeight = ans.scrollHeight + "px"; }
  });
});

/* ---------- custom cursor + magnetic buttons ---------- */
if (finePointer && !reduced) {
  var dot = document.getElementById("cDot"), ring = document.getElementById("cRing");
  var mx = innerWidth/2, my = innerHeight/2, rx = mx, ry = my;
  addEventListener("pointermove", function(e){
    mx = e.clientX; my = e.clientY;
    dot.style.transform = "translate(" + (mx-3) + "px," + (my-3) + "px)";
  });
  (function ringLoop(){
    rx += (mx - rx) * .16; ry += (my - ry) * .16;
    ring.style.transform = "translate(" + (rx - ring.offsetWidth/2) + "px," + (ry - ring.offsetHeight/2) + "px)";
    requestAnimationFrame(ringLoop);
  })();
  document.querySelectorAll("a, button, select, input, .extra, .svc-row").forEach(function(el){
    el.addEventListener("pointerenter", function(){ ring.classList.add("grow"); });
    el.addEventListener("pointerleave", function(){ ring.classList.remove("grow"); });
  });
  document.querySelectorAll(".magnetic").forEach(function(el){
    el.addEventListener("pointermove", function(e){
      var r = el.getBoundingClientRect();
      el.style.transform = "translate(" + ((e.clientX - r.left - r.width/2) * .22) + "px," +
                                     ((e.clientY - r.top - r.height/2) * .32) + "px)";
    });
    el.addEventListener("pointerleave", function(){ el.style.transform = ""; });
  });
}

/* ---------- GSAP motion (graceful if CDN fails) ---------- */
if (window.gsap && !reduced) {
  gsap.registerPlugin(ScrollTrigger);
  gsap.from("h1 .line > span", {yPercent: 115, duration: 1.25, ease: "power4.out", stagger: .13, delay: .15});
  gsap.from(".hero-in", {y: 36, opacity: 0, duration: 1.05, ease: "power3.out", stagger: .12, delay: .55});
  gsap.from("header", {y: -70, opacity: 0, duration: .9, ease: "power3.out"});
  gsap.utils.toArray(".reveal").forEach(function(el){
    gsap.from(el, {y: 46, opacity: 0, duration: 1.05, ease: "power3.out",
      scrollTrigger: {trigger: el, start: "top 88%", once: true}});
  });
  gsap.utils.toArray(".parallax").forEach(function(el){
    gsap.fromTo(el, {y: 34}, {y: -14, ease: "none",
      scrollTrigger: {trigger: el, start: "top bottom", end: "bottom top", scrub: 1.1}});
  });
  gsap.to(".cta-final .giant", {backgroundPosition: "100% 0", ease: "none",
    scrollTrigger: {trigger: ".cta-final", start: "top bottom", end: "center center", scrub: 1}});
}

/* ---------- Three.js hero scene (graceful fallback) ---------- */
(function(){
  var canvas = document.getElementById("scene");
  if (!window.THREE || !canvas) return; /* CSS gradient hero remains */
  try {
    var renderer = new THREE.WebGLRenderer({canvas: canvas, alpha: true, antialias: true});
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    var scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x07080c, 0.055);
    var camera = new THREE.PerspectiveCamera(46, 1, .1, 100);
    camera.position.set(0, 0, 9.5);
    var group = new THREE.Group(); scene.add(group);

    /* wireframe torus knot core */
    var knot = new THREE.Mesh(
      new THREE.TorusKnotGeometry(1.55, .46, 220, 28),
      new THREE.MeshBasicMaterial({color: 0x7c6cff, wireframe: true, transparent: true, opacity: .38})
    );
    group.add(knot);
    var knotInner = new THREE.Mesh(
      new THREE.TorusKnotGeometry(1.55, .46, 140, 18),
      new THREE.MeshStandardMaterial({color: 0x10122a, roughness: .52, metalness: .6, transparent: true, opacity: .92})
    );
    knotInner.scale.setScalar(.985); group.add(knotInner);

    /* orbiting rings */
    [2.55, 3.05].forEach(function(r, i){
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, .012, 8, 220),
        new THREE.MeshBasicMaterial({color: i ? 0x3ee6d8 : 0x8f7fff, transparent: true, opacity: i ? .35 : .5})
      );
      ring.rotation.x = Math.PI / 2.35 + i * .5; ring.rotation.y = i * .7;
      ring.userData.speed = i ? -.12 : .09;
      group.add(ring); group.userData["ring" + i] = ring;
    });

    /* particle sphere shell */
    var count = 620, pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    var palette = [new THREE.Color(0x8f7fff), new THREE.Color(0x3ee6d8), new THREE.Color(0x5f8dff), new THREE.Color(0xffffff)];
    for (var i = 0; i < count; i++) {
      var th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      var rad = 3.3 + Math.random() * 1.9;
      pos[i*3]   = rad * Math.sin(ph) * Math.cos(th);
      pos[i*3+1] = rad * Math.cos(ph) * .82;
      pos[i*3+2] = rad * Math.sin(ph) * Math.sin(th);
      var c = palette[i % palette.length];
      col[i*3] = c.r; col[i*3+1] = c.g; col[i*3+2] = c.b;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    var points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: .021, vertexColors: true, transparent: true, opacity: .5,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    group.add(points);

    scene.add(new THREE.AmbientLight(0x8899ff, .55));
    var key = new THREE.PointLight(0x8f7fff, 1.5, 40); key.position.set(6, 4, 6); scene.add(key);
    var rim = new THREE.PointLight(0x3ee6d8, 1.05, 40); rim.position.set(-7, -3, 4); scene.add(rim);

    var tx = 0, ty = 0, cx = 0, cy = 0;
    if (finePointer && !reduced) {
      addEventListener("pointermove", function(e){
        tx = (e.clientX / innerWidth - .5) * 2;
        ty = (e.clientY / innerHeight - .5) * 2;
      });
    }
    function layout(){
      var w = canvas.clientWidth, h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      var wide = w > 900;
      group.position.x = wide ? 2.95 : 0;
      group.position.y = wide ? .1 : 2.15;
      var s = wide ? .94 : .48;
      group.scale.setScalar(s);
    }
    layout(); addEventListener("resize", layout);

    var clock = new THREE.Clock(), visible = true;
    new IntersectionObserver(function(es){ visible = es[0].isIntersecting; })
      .observe(canvas.parentElement);
    (function animate(){
      requestAnimationFrame(animate);
      if (!visible) return;
      var t = clock.getElapsedTime();
      cx += (tx - cx) * .045; cy += (ty - cy) * .045;
      knot.rotation.set(t * .16, t * .21, t * .07);
      knotInner.rotation.copy(knot.rotation);
      points.rotation.y = t * .045;
      points.rotation.x = Math.sin(t * .12) * .08;
      group.userData.ring0.rotation.z = t * .09;
      group.userData.ring1.rotation.z = -t * .12;
      group.rotation.y = cx * .38;
      group.rotation.x = cy * .24;
      group.position.y += Math.sin(t * .8) * .0016;
      camera.position.x = cx * .55;
      camera.position.y = -cy * .4;
      camera.lookAt(group.position.x * .55, 0, 0);
      renderer.render(scene, camera);
      if (reduced) { /* single static frame */ }
    })();
    if (reduced) renderer.render(scene, camera);
  } catch (err) { /* WebGL unavailable: CSS gradient hero remains */ }
})();

/* ---------- contact enquiry builder (contact page only) ---------- */
var enqService=document.getElementById("enqService");
if(enqService){
  var enqName=document.getElementById("enqName"),enqBiz=document.getElementById("enqBiz"),
      enqCity=document.getElementById("enqCity"),enqPhone=document.getElementById("enqPhone"),
      enqMsg=document.getElementById("enqMsg"),enqBtn=document.getElementById("enqBtn"),
      enqWa=document.getElementById("enqWa"),enqCopy=document.getElementById("enqCopy"),
      enqMailto=document.getElementById("enqMailto"),enqSummary=document.getElementById("enqSummary");
  function enq(){
    var s=enqService.value;
    var lines=["Hello TradeCrest, mujhe apne business ke liye project start karna hai.",
      "Service: "+s,
      enqName.value?"Mera naam: "+enqName.value:"",
      enqBiz.value?"Business: "+enqBiz.value:"",
      enqCity && enqCity.value?"City: "+enqCity.value:"",
      enqPhone && enqPhone.value?"Mera phone/WhatsApp: "+enqPhone.value:"",
      enqMsg.value?"Requirement: "+enqMsg.value:"",
      "Please final price aur delivery time confirm kar dijiye."].filter(Boolean);
    var body=lines.join("\n"), subject="New project enquiry: "+s;
    enqSummary.textContent=body;
    enqBtn.href=gmailLink(subject,body);
    if(enqWa){
      enqWa.href=waLink(body);
      if(String(WHATSAPP_NUMBER||"").replace(/\D/g,"")){enqWa.target="_blank";enqWa.rel="noopener";}
    }
    if(enqMailto) enqMailto.href=mailtoLink(subject,body);
    if(enqCopy) enqCopy.onclick=function(){copyText(subject+"\n\n"+body,enqCopy);};
  }
  [enqService,enqName,enqBiz,enqCity,enqPhone,enqMsg].forEach(function(el){
    if(el){el.addEventListener("input",enq);el.addEventListener("change",enq);}
  });
  enq();
}
})();
