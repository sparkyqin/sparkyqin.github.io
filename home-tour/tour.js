'use strict';
const spaces = [
  ['living','客厅',-44,[[1,1.79],[2,143.67]]],
  ['dining','餐厅',-85,[[0,-152.04],[3,14.97],[4,-56.5],[5,117.49]]],
  ['master','主卧',-90,[[0,-12.52],[6,-178.2]]],
  ['guest','次卧',-90,[[1,152.92]]],
  ['kitchen','厨房',55,[[1,167.51]]],
  ['bath','卫生间',0,[[1,-39.06]]],
  ['balcony','阳台',0,[[2,46.9]]]
];
const $ = q => document.querySelector(q);
const stage=$('#stage'), world=$('.world'), links=$('#links'), nav=$('nav'), statusBox=$('#loading');
const canvas=$('#panorama'), rad=d=>d*Math.PI/180, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const version='continuous-minimal-20261207b';
let yaw=0,pitch=0,focal=400,current=-1,ticket=0,raf=0,fov=78,ready=false;
let gl=null, program, texture, uViewport,uFocal,uAngle,uSize;
const cache=new Map(), pointers=new Map();
function initGL(){
  try {
    gl=canvas.getContext('webgl',{alpha:false,antialias:false,powerPreference:'low-power'});
    if(!gl)throw Error('Use continuous cube faces');
    const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('Shader unavailable');return s;};
    program=gl.createProgram();
    gl.attachShader(program,compile(gl.VERTEX_SHADER,'attribute vec2 position;void main(){gl_Position=vec4(position,0.,1.);}'));
    gl.attachShader(program,compile(gl.FRAGMENT_SHADER,`
      precision highp float;
      uniform sampler2D panorama;
      uniform vec2 viewport,angle,imageSize;
      uniform float focal;
      void main(){
        vec3 d=normalize(vec3((gl_FragCoord.x-viewport.x*.5)/focal,(viewport.y*.5-gl_FragCoord.y)/focal,-1.));
        float y=d.y*cos(angle.y)+d.z*sin(angle.y);
        float z=-d.y*sin(angle.y)+d.z*cos(angle.y);
        float x=d.x*cos(angle.x)-z*sin(angle.x);
        z=d.x*sin(angle.x)+z*cos(angle.x);
        float u=fract(.5+atan(x,-z)/6.28318530718);
        float v=clamp(.5+atan(y,length(vec2(x,z)))/3.14159265359,0.,1.);
        float px=u*imageSize.x-.5;
        float lo=floor(px),t=fract(px);
        vec2 uv0=vec2((mod(lo,imageSize.x)+.5)/imageSize.x,v);
        vec2 uv1=vec2((mod(lo+1.,imageSize.x)+.5)/imageSize.x,v);
        gl_FragColor=mix(texture2D(panorama,uv0),texture2D(panorama,uv1),t);
      }`));
    gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Program unavailable');
    gl.useProgram(program);const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
    const p=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
    uViewport=gl.getUniformLocation(program,'viewport');uFocal=gl.getUniformLocation(program,'focal');uAngle=gl.getUniformLocation(program,'angle');uSize=gl.getUniformLocation(program,'imageSize');
    texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
    for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);
    for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program,'panorama'),0);
  }catch(e){gl=null;}
  world.hidden=!!gl;canvas.hidden=!gl;
}
initGL();
// Software projection uses the same continuous panorama if WebGL is unavailable.
// It avoids CSS 3D face sorting, atlas sampling, and visible cube boundaries.
const software=document.createElement('canvas');software.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';software.setAttribute('aria-hidden','true');stage.append(software);
const ctx=software.getContext('2d',{alpha:false});
software.hidden=!!gl;world.hidden=true;
let sourcePixels=null,sourceWidth=0,sourceHeight=0,rayKey='',rays=null,frame=null;
function setSoftwareImage(img){
  const temp=document.createElement('canvas');temp.width=img.naturalWidth;temp.height=img.naturalHeight;
  const c=temp.getContext('2d',{willReadFrequently:true});c.drawImage(img,0,0);
  sourceWidth=temp.width;sourceHeight=temp.height;sourcePixels=c.getImageData(0,0,temp.width,temp.height).data;
}
function renderSoftware(w,h){
  if(!sourcePixels)return;
  const scale=Math.min(1,(pointers.size?720:1100)/Math.max(w,h)),ww=Math.round(w*scale),hh=Math.round(h*scale);
  const key=ww+':'+hh+':'+fov;
  if(key!==rayKey){
    software.width=ww;software.height=hh;frame=ctx.createImageData(ww,hh);rays=new Float32Array(ww*hh*3);
    const f=focal*scale;let k=0;
    for(let y=0;y<hh;y++)for(let x=0;x<ww;x++){rays[k++]=(x+.5-ww/2)/f;rays[k++]=(y+.5-hh/2)/f;rays[k++]=-1;}
    rayKey=key;
  }
  const sy=Math.sin(rad(yaw)),cy=Math.cos(rad(yaw)),sp=Math.sin(rad(pitch)),cp=Math.cos(rad(pitch)),data=frame.data;
  for(let i=0,k=0;i<data.length;i+=4,k+=3){
    const dx=rays[k],dy=rays[k+1],dz=-1,y=dy*cp+dz*sp,z0=-dy*sp+dz*cp,x=dx*cy-z0*sy,z=dx*sy+z0*cy;
    const u=(.5+Math.atan2(x,-z)/(2*Math.PI))*sourceWidth-.5,v=(.5+Math.atan2(y,Math.hypot(x,z))/Math.PI)*sourceHeight-.5;
    const a=Math.floor(u),b=Math.floor(v),fu=u-a,fv=v-b;
    const x0=(a+sourceWidth)%sourceWidth,x1=(a+1+sourceWidth)%sourceWidth,y0=clamp(b,0,sourceHeight-1),y1=clamp(b+1,0,sourceHeight-1);
    const p00=(y0*sourceWidth+x0)*4,p01=(y0*sourceWidth+x1)*4,p10=(y1*sourceWidth+x0)*4,p11=(y1*sourceWidth+x1)*4;
    for(let c=0;c<3;c++)data[i+c]=(sourcePixels[p00+c]*(1-fu)+sourcePixels[p01+c]*fu)*(1-fv)+(sourcePixels[p10+c]*(1-fu)+sourcePixels[p11+c]*fu)*fv;
    data[i+3]=255;
  }
  ctx.putImageData(frame,0,0);
}
function loadImage(src){
  if(cache.has(src))return cache.get(src);
  const p=new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=src+'?v='+version;});
  cache.set(src,p);p.catch(()=>cache.delete(src));return p;
}
function paint(){
  raf=0;const w=stage.clientWidth,h=stage.clientHeight;
  focal=Math.max(w,h)/2/Math.tan(rad(fov/2));
  stage.style.perspective=focal+'px';
  world.style.transform=`translateZ(${focal}px) rotateX(${pitch}deg) rotateY(${yaw}deg)`;
  if(gl&&ready){
    const scale=Math.min(devicePixelRatio||1,1.75),ww=Math.round(w*scale),hh=Math.round(h*scale);
    if(canvas.width!==ww||canvas.height!==hh){canvas.width=ww;canvas.height=hh;gl.viewport(0,0,ww,hh);}
    gl.uniform2f(uViewport,ww,hh);gl.uniform1f(uFocal,focal*scale);gl.uniform2f(uAngle,rad(yaw),rad(pitch));gl.drawArrays(gl.TRIANGLES,0,6);
  }else if(!gl)renderSoftware(w,h);
  for(const b of links.children){
    const a=rad(Number(b.dataset.angle)-yaw),lat=rad(-7),x=Math.sin(a)*Math.cos(lat),y=-Math.sin(lat),z=-Math.cos(a)*Math.cos(lat),p=rad(pitch);
    const yy=y*Math.cos(p)-z*Math.sin(p),zz=y*Math.sin(p)+z*Math.cos(p);
    const left=w/2-focal*x/zz,top=h/2-focal*yy/zz;
    b.hidden=zz>=-.01||left<35||left>w-35||top<110||top>h-140;
    b.style.left=left+'px';b.style.top=top+'px';
  }
}
function schedule(){if(!raf)raf=requestAnimationFrame(paint);}
const initialPitch=[-6,-15,-22,-20,-22,-30,-12];
function reset(){if(current<0)return;yaw=spaces[current][2];pitch=initialPitch[current];fov=78;schedule();}
async function enter(i){
  const id=++ticket,[key,name,initial,exits]=spaces[i];
  statusBox.hidden=false;statusBox.textContent='正在打开'+name+'…';stage.setAttribute('aria-busy','true');
  try{
    const img=await loadImage(key+'.webp');
    if(id!==ticket)return;
    if(gl){gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img);gl.uniform2f(uSize,img.naturalWidth,img.naturalHeight);ready=true;}
    else setSoftwareImage(img);
    current=i;yaw=initial;pitch=initialPitch[i];fov=78;$('h1').textContent=name;document.title=name+' · 归家极简漫游';
    links.replaceChildren();for(const [j,angle] of exits){const b=document.createElement('button');b.textContent=spaces[j][1];b.setAttribute('aria-label','前往'+spaces[j][1]);b.dataset.angle=angle;b.onclick=()=>enter(j);links.append(b);}
    [...nav.children].forEach((b,j)=>b.setAttribute('aria-current',String(i===j)));
    statusBox.hidden=true;stage.setAttribute('aria-busy','false');paint();
  }catch(e){
    if(id!==ticket)return;statusBox.textContent=name+'暂时未能打开';const retry=document.createElement('button');retry.textContent='重试';retry.onclick=()=>enter(i);statusBox.append(retry);stage.setAttribute('aria-busy','false');
  }
}
spaces.forEach((s,i)=>{const b=document.createElement('button');b.type='button';b.textContent=s[1];b.onclick=()=>enter(i);nav.append(b);});
stage.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;stage.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);});
stage.addEventListener('pointermove',e=>{
  const prev=pointers.get(e.pointerId);if(!prev)return;
  if(pointers.size===2){const other=[...pointers].find(([id])=>id!==e.pointerId)[1];const before=Math.hypot(prev[0]-other[0],prev[1]-other[1]),after=Math.hypot(e.clientX-other[0],e.clientY-other[1]);if(before>5&&after>5)fov=clamp(fov*before/after,55,95);}
  else{yaw-=(e.clientX-prev[0])*180/Math.PI/focal;pitch=clamp(pitch+(e.clientY-prev[1])*180/Math.PI/focal,-75,75);}
  pointers.set(e.pointerId,[e.clientX,e.clientY]);schedule();
});
for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,e=>{pointers.delete(e.pointerId);schedule();});
stage.addEventListener('wheel',e=>{e.preventDefault();fov=clamp(fov+e.deltaY*.025,55,95);schedule();},{passive:false});
window.addEventListener('keydown',e=>{
  if($('dialog').open||e.altKey||e.ctrlKey||e.metaKey)return;
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return;
  e.preventDefault();if(e.key==='Home')reset();
  else{yaw+=e.key==='ArrowRight'?5:e.key==='ArrowLeft'?-5:0;pitch=clamp(pitch+(e.key==='ArrowUp'?5:e.key==='ArrowDown'?-5:0),-75,75);schedule();}
});
$('#reset').onclick=reset;$('#home').onclick=()=>enter(0);window.addEventListener('resize',schedule);
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();gl=null;ready=false;canvas.hidden=true;software.hidden=false;enter(Math.max(0,current));});
enter(0);
