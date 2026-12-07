/* Três modos de visualização. Recursos locais separados da aplicação. */
(()=>{
'use strict';
const $=id=>document.getElementById(id), resourceBase=new URL('../02_Recursos/',location.href);
const url=path=>new URL(path,resourceBase).href;
let catalogPromise, model, viewerPromise, selected=[], current=0, active='2d', initialCamera=null, orbitFrame=0, orbitLast=0, spinning=false, cameraCommand=0, spinPose=null;
function catalog(){return catalogPromise ||= fetch(url('catalogo.json')).then(r=>{if(!r.ok)throw Error('Catálogo de recursos indisponível: '+r.status);return r.json();}).then(c=>{if(c.pranchas.length!==20||!c.modelo.url)throw Error('Catálogo incompleto.');return c;}).catch(e=>{catalogPromise=null;throw e;});}
function fullscreen(el){if(document.fullscreenElement)document.exitFullscreen();else if(el.requestFullscreen)el.requestFullscreen().catch(e=>alert('Tela cheia indisponível: '+e.message));}
async function loadModel(){
 if(model)return; if(viewerPromise)return viewerPromise;
 viewerPromise=(async()=>{
  $('model-status').textContent='Carregando visualizador e modelo (71 MiB)…';
  const c=await catalog();$('model-download').href=url(c.modelo.url);
  await import('https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer.min.js');
  await customElements.whenDefined('model-viewer');
  model=document.createElement('model-viewer');model.setAttribute('orientation','0deg -90deg 0deg');model.setAttribute('camera-controls','');model.setAttribute('touch-action','pan-y');model.setAttribute('alt','Modelo texturizado real do Jardim Universitário');model.setAttribute('camera-orbit','45deg 55deg auto');model.setAttribute('shadow-intensity','0');model.setAttribute('exposure','1');model.setAttribute('loading','eager');
  model.addEventListener('progress',e=>{$('model-status').textContent='Carregando modelo: '+Math.round(e.detail.totalProgress*100)+'%';});
  model.addEventListener('load',async()=>{
   const m=model; await m.updateComplete; m.jumpCameraToGoal();
   await new Promise(requestAnimationFrame);if(model!==m)return;
   m.jumpCameraToGoal();initialCamera=captureCamera(m);$('model-status').hidden=true;
  });
  model.addEventListener('pointerdown',stopOrbit);model.addEventListener('wheel',stopOrbit,{passive:true});
  model.addEventListener('error',()=>{$('model-status').hidden=false;$('model-status').textContent='Não foi possível renderizar o GLB. Confira WebGL, o arquivo e a conexão.';stopOrbit();model.remove();model=null;initialCamera=null;});
  $('viewer-host').append(model);model.src=url(c.modelo.url);
 })().catch(e=>{$('model-status').hidden=false;$('model-status').textContent=e.message+' — selecione Modelo 3D novamente para tentar.';}).finally(()=>viewerPromise=null);
 return viewerPromise;
}
function category(p){let n=Number(p.id);return n<=3?'contexto':n<=7?'validacao':n<=16?'tematico':n<=18?'diagnostico':n===19?'ambiental':'3d';}
async function renderGallery(){try{const c=await catalog();const q=$('plate-search').value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu,'');const cat=$('plate-category').value;
 selected=c.pranchas.filter(p=>(cat==='all'||category(p)===cat)&&(p.id+' '+p.titulo).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu,'').includes(q));
 $('plates-status').textContent=selected.length+' de 20 pranchas';$('plates-grid').replaceChildren();
 selected.forEach((p,i)=>{const b=document.createElement('button');b.className='plate-card';const img=document.createElement('img');img.src=url(p.miniatura);img.loading='lazy';img.alt='Miniatura da prancha '+p.id;const text=document.createElement('span');text.textContent=p.id+' — '+p.titulo;b.append(img,text);b.addEventListener('click',()=>{current=i;showPlate();$('plate-dialog').showModal();});$('plates-grid').append(b);});
 }catch(e){$('plates-status').textContent=e.message;}}
function showPlate(){const p=selected[current];if(!p)return;$('plate-title').textContent=p.id+' — '+p.titulo;$('plate-image').src=url(p.previa);$('plate-image').alt=p.titulo;$('plate-pdf').href=url(p.pdf);$('plate-png').href=url(p.png);$('plate-prev').disabled=current===0;$('plate-next').disabled=current===selected.length-1;$('plate-caption').textContent=(current+1)+' / '+selected.length+' · Prévia otimizada. Utilize PDF ou PNG para o original.';}
function move(delta){if(current+delta>=0&&current+delta<selected.length){current+=delta;showPlate();}}
function setMode(mode){if(mode!=='2d')window.JU_PROFILE?.cancel();active=mode;document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));['2d','3d','pranchas'].forEach(m=>$('view-'+m).hidden=m!==mode);document.querySelector('.header-actions').hidden=mode!=='2d';if(mode==='2d'&&window.JU_MAP)requestAnimationFrame(()=>map.invalidateSize());if(mode==='3d')loadModel();if(mode==='pranchas')renderGallery();if(mode!=='3d')stopOrbit();}
 document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.mode)));
 function captureCamera(m){const o=m.getCameraOrbit(),t=m.getCameraTarget();return {theta:o.theta,phi:o.phi,radius:o.radius,target:`${t.x}m ${t.y}m ${t.z}m`,fov:m.getFieldOfView()};}
 function orbitString(c){return `${c.theta}rad ${c.phi}rad ${c.radius}m`;}
 function stopOrbit(){spinning=false;cancelAnimationFrame(orbitFrame);orbitFrame=0;orbitLast=0;$('model-spin').setAttribute('aria-pressed','false');}
 async function setCamera(goal){if(!model||!initialCamera)return;stopOrbit();const m=model, token=++cameraCommand, now=captureCamera(m);
   // Re-sincroniza a propriedade declarativa com o estado efetivo após interação.
   m.cameraOrbit=orbitString(now);m.cameraTarget=now.target;m.fieldOfView=`${now.fov}deg`;await m.updateComplete;if(token!==cameraCommand||m!==model)return;
   m.cameraTarget=goal.target;m.fieldOfView=`${goal.fov}deg`;m.cameraOrbit=orbitString(goal);await m.updateComplete;if(token===cameraCommand&&m===model)m.jumpCameraToGoal();
 }
 $('model-reset').onclick=()=>{if(initialCamera)setCamera({...initialCamera});};
 $('model-top').onclick=()=>{if(model&&initialCamera){const now=captureCamera(model);setCamera({...now,phi:0,theta:0,target:initialCamera.target});}};
 async function orbitTick(time){if(!spinning||!model)return;const m=model,token=cameraCommand,dt=orbitLast?Math.min(0.05,(time-orbitLast)/1000):0;orbitLast=time;spinPose.theta+=dt*Math.PI/12;m.cameraOrbit=orbitString(spinPose);await m.updateComplete;if(!spinning||m!==model||token!==cameraCommand)return;m.jumpCameraToGoal();orbitFrame=requestAnimationFrame(orbitTick);}
 $('model-spin').onclick=()=>{if(!model||!initialCamera)return;if(spinning){stopOrbit();return;}cameraCommand++;spinPose=captureCamera(model);spinning=true;orbitLast=0;$('model-spin').setAttribute('aria-pressed','true');orbitFrame=requestAnimationFrame(orbitTick);};
 $('model-full').onclick=()=>fullscreen($('model-stage'));
 $('plate-search').oninput=renderGallery;$('plate-category').onchange=renderGallery;$('plate-prev').onclick=()=>move(-1);$('plate-next').onclick=()=>move(1);$('plate-close').onclick=()=>$('plate-dialog').close();$('plate-full').onclick=()=>fullscreen($('plate-dialog'));$('plate-dialog').addEventListener('keydown',e=>{if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1);});
})();
