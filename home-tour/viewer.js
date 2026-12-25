'use strict';

const rooms = [
  { key: 'living', name: '客厅', file: 'living-continuous-v2.webp', projection: 'sphere', yaw: -86, pitch: -17, exits: [[1, 1.79], [2, 136]] },
  { key: 'dining', name: '餐厅', file: 'dining-continuous-v2.webp', projection: 'sphere', yaw: -68, pitch: -18, exits: [[0, -152.04], [3, 14.97], [4, -56.5], [5, 117.49]] },
  { key: 'master', name: '主卧', file: 'master-continuous-v2.webp', projection: 'sphere', yaw: -91, pitch: -24, exits: [[0, -12.52], [6, -178.2]] },
  { key: 'guest', name: '次卧', file: 'guest-continuous-v2.webp', projection: 'sphere', yaw: -45, pitch: -14, exits: [[1, 152.92]] },
  { key: 'kitchen', name: '厨房', file: 'kitchen-continuous-v2.webp', projection: 'sphere', yaw: 18, pitch: -20, exits: [[1, 167.51]] },
  { key: 'bath', name: '卫生间', file: 'bath-continuous-v2.webp', projection: 'sphere', yaw: -19, pitch: -28, exits: [[1, -39.06]] },
  { key: 'balcony', name: '阳台', file: 'balcony-continuous-v2.webp', projection: 'sphere', yaw: -114, pitch: -16, exits: [[2, 46.9]] }
];

const stage = document.querySelector('#stage');
const canvas = document.querySelector('#panorama');
const softwareCanvas = document.querySelector('#software');
const links = document.querySelector('#links');
const navigation = document.querySelector('nav');
const statusBox = document.querySelector('#loading');
const pointers = new Map();
const imageCache = new Map();
const radians = degrees => degrees * Math.PI / 180;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

let currentRoom = -1;
let loadTicket = 0;
let yaw = 0;
let pitch = 0;
let fieldOfView = 90;
let focalLength = 400;
let pendingFrame = 0;
let activeImage;
let renderer;

function createWebGLRenderer() {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Panorama shader failed');
    return shader;
  }

  try {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, `
      attribute vec2 position;
      void main() { gl_Position = vec4(position, 0.0, 1.0); }
    `));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `
      precision highp float;
      uniform sampler2D panorama;
      uniform vec2 viewport, angle, imageSize;
      uniform float focal, spherical;

      void main() {
        vec3 ray = vec3((gl_FragCoord.x - viewport.x * .5) / focal,
                        (viewport.y * .5 - gl_FragCoord.y) / focal, -1.);
        float y = ray.y * cos(angle.y) + ray.z * sin(angle.y);
        float z0 = -ray.y * sin(angle.y) + ray.z * cos(angle.y);
        float x = ray.x * cos(angle.x) - z0 * sin(angle.x);
        float z = ray.x * sin(angle.x) + z0 * cos(angle.x);

        if (spherical > .5) {
          float u = fract(.5 + atan(x, -z) / 6.28318530718);
          float v = clamp(.5 + atan(y, length(vec2(x, z))) / 3.14159265359, 0., 1.);
          // Interpolate across longitude zero, including NPOT textures on WebGL 1.
          float pixel = u * imageSize.x - .5;
          float left = floor(pixel);
          vec2 first = vec2((mod(left, imageSize.x) + .5) / imageSize.x, v);
          vec2 second = vec2((mod(left + 1., imageSize.x) + .5) / imageSize.x, v);
          gl_FragColor = mix(texture2D(panorama, first), texture2D(panorama, second), fract(pixel));
        } else {
          vec3 extent = abs(vec3(x, y, z));
          float face;
          vec2 uv;
          if (extent.z >= extent.x && extent.z >= extent.y) {
            face = z < 0. ? 0. : 2.;
            uv = vec2(z < 0. ? x : -x, y) / extent.z;
          } else if (extent.x >= extent.y) {
            face = x > 0. ? 1. : 3.;
            uv = vec2(x > 0. ? z : -z, y) / extent.x;
          } else {
            face = y < 0. ? 4. : 5.;
            uv = vec2(x, y < 0. ? -z : z) / extent.y;
          }
          vec2 inset = vec2(1.5, 1.) / imageSize;
          uv = clamp((uv + 1.) * .5, inset, 1. - inset);
          uv = (uv + vec2(mod(face, 3.), floor(face / 3.))) / vec2(3., 2.);
          gl_FragColor = texture2D(panorama, uv);
        }
      }
    `));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Panorama program failed');
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const parameter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, parameter, gl.LINEAR);
    for (const parameter of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, parameter, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program, 'panorama'), 0);
    const uniforms = Object.fromEntries(['viewport', 'angle', 'imageSize', 'focal', 'spherical'].map(name => [name, gl.getUniformLocation(program, name)]));

    return {
      setImage(image, spherical) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        gl.uniform2f(uniforms.imageSize, image.naturalWidth, image.naturalHeight);
        gl.uniform1f(uniforms.spherical, spherical ? 1 : 0);
      },
      draw(width, height) {
        const scale = Math.min(window.devicePixelRatio || 1, 1.75);
        const pixelWidth = Math.round(width * scale);
        const pixelHeight = Math.round(height * scale);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
          gl.viewport(0, 0, pixelWidth, pixelHeight);
        }
        gl.uniform2f(uniforms.viewport, pixelWidth, pixelHeight);
        gl.uniform2f(uniforms.angle, radians(yaw), radians(pitch));
        gl.uniform1f(uniforms.focal, focalLength * scale);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    };
  } catch (error) {
    return null;
  }
}

function createSoftwareRenderer() {
  const context = softwareCanvas.getContext('2d', { alpha: false });
  let pixels, imageWidth, imageHeight, spherical, frame, rayX, rayY, rayKey;
  return { software:true,
    setImage(image, isSpherical) {
      const sourceCanvas = document.createElement('canvas');
      imageWidth = sourceCanvas.width = image.naturalWidth;
      imageHeight = sourceCanvas.height = image.naturalHeight;
      const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
      sourceContext.drawImage(image, 0, 0);
      pixels = sourceContext.getImageData(0, 0, imageWidth, imageHeight).data;
      spherical = isSpherical;
    },
    draw(width, height) {
      const scale = Math.min(1, (pointers.size || motion ? 620 : 1100) / Math.max(width, height));
      const pixelWidth = Math.round(width * scale);
      const pixelHeight = Math.round(height * scale);
      const key = `${pixelWidth}:${pixelHeight}:${fieldOfView}`;
      if (key !== rayKey) {
        softwareCanvas.width = pixelWidth;
        softwareCanvas.height = pixelHeight;
        frame = context.createImageData(pixelWidth, pixelHeight);
        rayX = Float32Array.from({ length: pixelWidth }, (_, x) => (x + .5 - pixelWidth / 2) / (focalLength * scale));
        rayY = Float32Array.from({ length: pixelHeight }, (_, y) => (y + .5 - pixelHeight / 2) / (focalLength * scale));
        rayKey = key;
      }
      const sinYaw = Math.sin(radians(yaw)), cosYaw = Math.cos(radians(yaw));
      const sinPitch = Math.sin(radians(pitch)), cosPitch = Math.cos(radians(pitch));
      const faceSize = imageWidth / 3;
      const output = frame.data;

      for (let row = 0; row < pixelHeight; row++) {
        const y = rayY[row] * cosPitch - sinPitch;
        const unrotatedZ = -rayY[row] * sinPitch - cosPitch;
        for (let column = 0; column < pixelWidth; column++) {
          const x = rayX[column] * cosYaw - unrotatedZ * sinYaw;
          const z = rayX[column] * sinYaw + unrotatedZ * cosYaw;
          let u, v, minimumX = 0, maximumX = imageWidth - 1, minimumY = 0, maximumY = imageHeight - 1;
          if (spherical) {
            u = (.5 + Math.atan2(x, -z) / (2 * Math.PI)) * imageWidth - .5;
            v = (.5 + Math.atan2(y, Math.hypot(x, z)) / Math.PI) * imageHeight - .5;
          } else {
            const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
            let face, horizontal, vertical;
            if (az >= ax && az >= ay) {
              face = z < 0 ? 0 : 2;
              horizontal = (z < 0 ? x : -x) / az;
              vertical = y / az;
            } else if (ax >= ay) {
              face = x > 0 ? 1 : 3;
              horizontal = (x > 0 ? z : -z) / ax;
              vertical = y / ax;
            } else {
              face = y < 0 ? 4 : 5;
              horizontal = x / ay;
              vertical = (y < 0 ? -z : z) / ay;
            }
            minimumX = face % 3 * faceSize;
            maximumX = minimumX + faceSize - 1;
            minimumY = Math.floor(face / 3) * faceSize;
            maximumY = minimumY + faceSize - 1;
            u = minimumX + (horizontal + 1) * .5 * faceSize - .5;
            v = minimumY + (vertical + 1) * .5 * faceSize - .5;
          }
          const floorX = Math.floor(u), floorY = Math.floor(v);
          const fractionX = u - floorX, fractionY = v - floorY;
          const x0 = spherical ? (floorX + imageWidth) % imageWidth : clamp(floorX, minimumX, maximumX);
          const x1 = spherical ? (floorX + 1 + imageWidth) % imageWidth : clamp(floorX + 1, minimumX, maximumX);
          const y0 = clamp(floorY, minimumY, maximumY), y1 = clamp(floorY + 1, minimumY, maximumY);
          const topLeft = (y0 * imageWidth + x0) * 4, topRight = (y0 * imageWidth + x1) * 4;
          const bottomLeft = (y1 * imageWidth + x0) * 4, bottomRight = (y1 * imageWidth + x1) * 4;
          const destination = (row * pixelWidth + column) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const top = pixels[topLeft + channel] * (1 - fractionX) + pixels[topRight + channel] * fractionX;
            const bottom = pixels[bottomLeft + channel] * (1 - fractionX) + pixels[bottomRight + channel] * fractionX;
            output[destination + channel] = top * (1 - fractionY) + bottom * fractionY;
          }
          output[destination + 3] = 255;
        }
      }
      context.putImageData(frame, 0, 0);
    }
  };
}

renderer = createWebGLRenderer();
if (!renderer) {
  canvas.hidden = true;
  softwareCanvas.hidden = false;
  renderer = createSoftwareRenderer();
}

const $=s=>document.querySelector(s);
const icons={
  pano:'M2 5Q12 9 22 5V19Q12 15 2 19ZM8 12H16M13 9L16 12L13 15',
  walk:'M14 4a1.6 1.6 0 1 0 0 .1M5 13L7 9L12 7L16 12L20 13M12 8L10 14L15 17L16 22M10 14L8 19L4 22',
  help:'M22 12a10 10 0 1 1 0-.1M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14M12 17v.35',
  eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15.5 12a3.5 3.5 0 1 1 0-.1',
  full:'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15',
  expand:'M4 20L20 4M10 20H4V14M14 4H20V10',up:'M5 19L19 5M6 5H19V18',
  left:'M15 5L8 12L15 19',right:'M9 5L16 12L9 19',play:'M6 4L20 12L6 20Z',
  pause:'M6 4H9V20H6ZM15 4H18V20H15Z',reset:'M3 11a9 9 0 1 1 2 7M3 4V11H10M12 9V12L15 14',
  close:'M6 6L18 18M6 18L18 6',door:'M4 14L12 6L20 14M7 18L12 13L17 18'
};
function icon(key) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:'+(['play','pause'].includes(key)?'currentColor':'none')+'"><path d="'+icons[key]+'"/></svg>';
}
document.querySelectorAll('[data-i]').forEach(el=>el.innerHTML=icon(el.dataset.i));
const walkCanvas=$('#walk'), fade=$('#fade'), map=$('#map'), help=$('#instructions');
const joystick=$('#joystick'), keys=new Set();
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const sequence=[0,1,4,3,5,2,6];
const wrap=a=>((a+180)%360+360)%360-180;
const ease=t=>t*t*(3-2*t);
let walking=false, drawWalk, position=views[0].slice(), bob=0, travel=0;
let motion=null, paused=false, auto=false, speed=1, lastTime=0, stick=[0,0];
let tipTimer, transition, loading=false;
function tip(msg,ms=3300){
  clearTimeout(tipTimer);
  $('#tip').textContent=msg;
  $('#tip').classList.add('visible');
  tipTimer=setTimeout(()=>$('#tip').classList.remove('visible'),ms);
}
function loadImage(file) {
  if(imageCache.has(file)) return imageCache.get(file);
  const image=new Image();
  const request=new Promise((resolve,reject)=>{
    image.onload=()=>resolve(image);
    image.onerror=reject;
    image.src=file;
  });
  imageCache.set(file,request);
  request.catch(()=>imageCache.delete(file));
  return request;
}

// Both maps share the geometry used for collision and routing.
const mini=$('#mini svg'), plan=$('#plan svg');
const rect=(l,t,w,h,color,r=0,stroke='none')=>'<rect x="'+l+'" y="'+t+'" width="'+w+'" height="'+h+'" fill="'+color+'" rx="'+r+'" stroke="'+stroke+'" stroke-width=".024"/>';
function buildMap(svg,small) {
  let parts='<defs><pattern id="wood" width=".24" height="1.6" patternUnits="userSpaceOnUse"><rect width=".24" height="1.6" fill="#e3c39f" stroke="#d6b690" stroke-width=".015"/></pattern></defs>';
  for(const s of floors) parts+='<g data-room="'+s.id+'">'+rect(s.l,s.t,s.r-s.l,s.b-s.t,small?'#fff3':s.kind==='tile'?'#ddd4c5':'url(#wood)')+'</g>';
  if(!small) {
    for(const [x,z,w,d] of furnishings) parts+=rect(x-w/2+.04,z-d/2+.08,w,d,'#59330e33',.06)+rect(x-w/2,z-d/2,w,d,'#f3ebde',.06,'#ae9270');
    for(let i=0;i<3;i++) parts+=rect(.39,6.34+i*.76,.69,.74,'#e9d9c2',.1,'#b39a7a');
    parts+=rect(.14,6.25,.24,2.46,'#d5c2a7',.08)+rect(1,3.92,1.2,.76,'#bf9164',.06);
    for(const z of [10.72,11.43]) parts+=rect(2.19,z,.4,.64,'#fffaf4',.09,'#c6b9a7');
    parts+=rect(3.38,10.64,.46,1.52,'#a6a888')+rect(2.09,.52,.74,.39,'#fffbf4',.08)+rect(1.88,1.66,1.14,.45,'#a6a888');
    parts+=rect(1.14,1.04,.44,.48,'#6b655d',.04)+rect(1.15,2.41,.42,.44,'#b2aaa1',.06);
  }
  for(const s of shell) if(s.kind==='plaster' && s.y===0) {
    if(!small) parts+=rect(s.l+.035,s.t+.06,s.r-s.l,s.b-s.t,'#0003');
    parts+=rect(s.l,s.t,s.r-s.l,s.b-s.t,small?'#fff':'#584939');
  }
  parts+='<g class="needle"><path fill="'+(small?'#ffc27d':'#537f68')+'" opacity=".63" d="M0 0L-1 -1.45Q0 -2 1 -1.45Z"/><circle r=".28" fill="'+(small?'#ffb467':'#4b6955')+'" stroke="white" stroke-width=".11"/></g>';
  svg.innerHTML=parts;
}
buildMap(mini,true);
buildMap(plan,false);
const labels=[[1.78,8.74],[2.68,4.18],[3.31,10.28],[3.12,1.78],[.77,1.94],[5.84,6.49],[3.48,14.37]];
rooms.forEach(({name},i)=>{
  const button=document.createElement('button');
  button.textContent=name;
  button.style.left=(labels[i][0]+.5)/8*100+'%';
  button.style.top=(labels[i][1]+.6)/16.1*100+'%';
  button.onclick=()=>{map.close();go(i);};
  navigation.append(button);
});
function updateRoom(i) {
  currentRoom=i;
  $('h1').textContent=rooms[i].name;
  $('#area').textContent=areas[i].toFixed(1)+' m²';
  for(const el of mini.querySelectorAll('[data-room]')) el.firstChild.setAttribute('fill',+el.dataset.room===i?'#f8ca83a6':'#ffffff26');
  [...navigation.children].forEach((el,j)=>el.setAttribute('aria-current',i===j));
  links.replaceChildren();
  if(!walking) for(const [target,angle] of rooms[i].exits) {
    const button=document.createElement('button');
    button.innerHTML='<i>'+icon('door')+'</i>'+rooms[target].name;
    button.setAttribute('aria-label','前往'+rooms[target].name);
    button.dataset.angle=angle;
    button.onclick=()=>go(target);
    links.append(button);
  }
}
function paint(){
  if(currentRoom<0) return;
  const w=stage.clientWidth,h=stage.clientHeight;
  if(!w || !h) return;
  const angle=fieldOfView+(walking?6:0)+(w<h?6:0);
  focalLength=Math.min(Math.max(w,h),1.55*Math.min(w,h))/2/Math.tan(radians(angle/2));
  if(walking) drawWalk(w,h,position,bob);
  else renderer.draw(w,h);
  const transform='translate('+position.join(' ')+') rotate('+yaw+')';
  mini.querySelector('.needle').setAttribute('transform',transform);
  if(map.open) plan.querySelector('.needle').setAttribute('transform',transform);
  for(const button of links.children) {
    const theta=radians(Number(button.dataset.angle)-yaw), lat=radians(-17), tilt=radians(pitch);
    const x=Math.sin(theta)*Math.cos(lat),y=-Math.sin(lat),z=-Math.cos(theta)*Math.cos(lat);
    const depth=y*Math.sin(tilt)+z*Math.cos(tilt);
    const left=w/2-focalLength*x/depth,top=h/2-focalLength*(y*Math.cos(tilt)-z*Math.sin(tilt))/depth;
    button.hidden=depth>=-.01 || left<54 || left>w-54 || top<95 || top>h-112 ||
      (w<720 && left<145 && top<220) || (w>=720 && left<245 && top>h-205) || auto;
    button.style.left=left+'px';button.style.top=top+'px';
  }
}
function snapshot(){
  transition?.cancel();
  if(currentRoom<0 || reduced.matches) return;
  paint();
  const src=walking?walkCanvas:(canvas.hidden?softwareCanvas:canvas);
  fade.width=src.width;fade.height=src.height;
  fade.getContext('2d').drawImage(src,0,0);
  fade.hidden=false;
  transition=fade.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(1.085)'}],{duration:570,easing:'ease-out'});
  transition.onfinish=()=>{fade.hidden=true;fade.width=1;};
}
function controls(){
  const active=motion || loading && auto;
  $('#play span').textContent=active?(paused?'继续漫游':'暂停漫游'):'自动漫游';
  $('#play i').innerHTML=icon(active&&!paused?'pause':'play');
  if(!active) $('#progress').style.transform='scaleX(0)';
  schedule();
}
function stop(){
  loadTicket++;loading=false;
  motion=null;auto=false;paused=false;bob=0;
  statusBox.hidden=currentRoom>=0;
  stage.setAttribute('aria-busy','false');
  controls();
}
function pause(){
  if(motion || auto) {paused=true;controls();}
  keys.clear();stick=[0,0];joystick.firstElementChild.style.transform='';
}
function spin(to,tilt,seconds,then){
  if(reduced.matches){yaw=to;pitch=tilt;}
  motion={kind:'spin',from:yaw,by:wrap(to-yaw),p:pitch,q:tilt,age:0,seconds,then};
  controls();
}
function destination(i) {
  if(walking) return [[-99,-14],[-72,-14],[-110,-21],[-42,-19],[27,-20],[-18,-22],[-107,-23]][i];
  return [rooms[i].yaw,rooms[i].pitch];
}
function beginLook(){
  const i=currentRoom,[aim,tilt]=destination(i);
  if(!walking) loadImage(rooms[sequence[(sequence.indexOf(i)+1)%7]].file).catch(()=>{});
  const turn=wrap(aim-23-yaw);
  const start=reduced.matches?aim:aim-23;
  spin(start,tilt,Math.max(.4,Math.abs(turn)/61),()=>{
    spin(reduced.matches?aim:aim+25,tilt+2,5.8,()=>go(sequence[(sequence.indexOf(i)+1)%7],true));
  });
}
function switchSurface(useWalk){
  walking=useWalk;
  canvas.hidden=walking || !!renderer.software;
  softwareCanvas.hidden=walking || !renderer.software;
  walkCanvas.hidden=!walking;
  joystick.hidden=!walking;
  document.body.classList.toggle('walking',walking);
  $('#photo').setAttribute('aria-pressed',!walking);
  $('#roam').setAttribute('aria-pressed',walking);
}
async function openPhoto(i,guided=false){
  const ticket=++loadTicket, first=currentRoom<0;
  loading=true;
  stage.setAttribute('aria-busy','true');
  statusBox.textContent='正在打开'+rooms[i].name+'…';
  statusBox.onclick=()=>{stop();openPhoto(i);};
  const timer=setTimeout(()=>{if(ticket===loadTicket)statusBox.hidden=false;},350);
  try{
    const image=await loadImage(rooms[i].file);
    if(ticket!==loadTicket) return;
    snapshot();
    renderer.setImage(image,true);
    activeImage=image;
    switchSurface(false);
    position=views[i].slice();
    updateRoom(i);
    yaw=rooms[i].yaw;pitch=rooms[i].pitch;fieldOfView=90;
    statusBox.hidden=true;
    if(guided){if(!reduced.matches)yaw-=23;beginLook();}
    else if(first){
      if(!reduced.matches) stage.animate([{transform:'scale(1.07)'},{transform:'scale(1)'}],{duration:1550,easing:'ease-out'});
      tip('拖动环顾 · 点击箭头换房间 · 户型图选房',4200);
    }
    paint();
  }catch(err){
    if(ticket!==loadTicket) return;
    stop();statusBox.hidden=false;statusBox.textContent='点击重试加载'+rooms[i].name;
    console.error(err);
  }finally{
    clearTimeout(timer);
    if(ticket===loadTicket){loading=false;stage.setAttribute('aria-busy','false');controls();}
  }
}
function go(i,guided=false){
  if(!guided) stop();
  if(i===currentRoom && !walking && !guided){resetView();return;}
  if(!walking){openPhoto(i,guided);return;}
  const path=route(position,views[i]);
  if(!path.length){stop();tip('请稍微移动后再试');return;}
  const total=path.reduce((sum,p,k)=>sum+distance(p,k?path[k-1]:position),0);
  motion={kind:'walk',path,total,done:0,goal:i};
  controls();
}
function toggle(){
  if(currentRoom<0) return;
  if(motion || auto) {paused=!paused;controls();return;}
  stop();auto=true;beginLook();
}
function step(dir){
  const i=motion?.goal??currentRoom;
  if(i>=0) go(sequence[(sequence.indexOf(i)+7+dir)%7]);
}
function moveTo(p) {
  travel+=distance(position,p);
  position=p;
  bob=reduced.matches?0:Math.sin(travel*9)*.015;
  const i=locate(...p);
  if(i>=0 && i!==currentRoom) updateRoom(i);
}
function follow(m,dt) {
  const target=m.path[0],gap=distance(position,target);
  // Look ahead into the next leg without cutting the actual corner.
  let bearing=heading(position,target);
  if(m.path.length>1 && gap<.56) {
    const next=heading(target,m.path[1]);
    bearing+=wrap(next-bearing)*.48*ease(1-gap/.56);
  }
  const delta=wrap(bearing-yaw);
  if(gap>.002) {
    yaw+=clamp(delta,-dt*110,dt*110);
    pitch+=(-10-pitch)*Math.min(1,dt*4);
  }
  const length=Math.abs(delta)>62 && gap>.002?0:Math.min(gap,dt*1.08*(1-.48*Math.min(1,Math.abs(delta)/62)));
  if(length>=gap) {moveTo(target);m.path.shift();}
  else if(length) moveTo(position.map((v,k)=>v+(target[k]-v)*length/gap));
  m.done+=length;
  if(!m.path.length) {
    bob=0;
    const [aim,tilt]=destination(m.goal);
    if(auto) beginLook();
    else spin(aim,tilt,Math.max(.5,Math.abs(wrap(aim-yaw))/75),stop);
  }
  return m.done/(m.total||1);
}
function frame(time){
  pendingFrame=0;
  const dt=clamp((time-lastTime)/1000,0,.05);lastTime=time;
  if(currentRoom<0) return;
  if(motion && !paused) {
    const m=motion;
    let fraction;
    if(m.kind==='walk') fraction=follow(m,dt*speed);
    else {
      m.age+=dt*speed;fraction=Math.min(1,m.age/m.seconds);
      yaw=m.from+m.by*ease(fraction);
      pitch=m.p+(m.q-m.p)*ease(fraction);
      if(fraction===1) {motion=null;m.then();}
    }
    if(motion) $('#progress').style.transform='scaleX('+fraction+')';
  }
  if(keys.size || stick.some(Boolean)){
    const key=k=>Number(keys.has(k));
    yaw+=dt*78*(key('arrowright')-key('arrowleft'));
    pitch=clamp(pitch+dt*55*(key('arrowup')-key('arrowdown')),-73,73);
    if(walking){
      const f=key('w')-key('s')-stick[1],s=key('d')-key('a')+stick[0];
      const pace=dt*1.38/Math.max(1,Math.hypot(f,s)),a=radians(yaw);
      const [x,z]=position,nx=x+pace*(f*Math.sin(a)+s*Math.cos(a)),nz=z+pace*(s*Math.sin(a)-f*Math.cos(a));
      const cx=free(nx,z)?nx:x;
      moveTo([cx,free(cx,nz)?nz:z]);
    }
  }
  paint();
  if(motion&&!paused || keys.size || stick.some(Boolean)) schedule();
}
function schedule(){
  if(!pendingFrame)pendingFrame=requestAnimationFrame(frame);
}
function resetView(){
  if(currentRoom<0) return;
  stop();fieldOfView=90;
  const [aim,tilt]=destination(currentRoom);
  yaw=aim;pitch=tilt;schedule();
}
function startWalk(){
  if(walking || currentRoom<0) return;
  stop();
  try {
    drawWalk??=createWalker(walkCanvas);
  } catch(error) {
    console.warn(error);
    tip('当前设备无法启用 WebGL，已保留全景漫游',5000);
    return;
  }
  snapshot();
  switchSurface(true);
  updateRoom(currentRoom);
  resetView();
  tip('摇杆或 WASD 行走 · 拖动转向 · 户型图选目的地',4300);
  paint();
}
function clean(value) {
  document.body.classList.toggle('clean',value);
  $('#show').hidden=!value;
}
function showMap(){
  if(map.open){map.close();return;}
  pause();
  $('#plan').hidden=false;
  $('#map img').hidden=true;
  $('#original').textContent='查看原图';
  $('#map p').textContent=walking?'选择目的地，自动步行前往':'选择房间进入全景';
  $('#map p').hidden=false;map.showModal();schedule();
}
function fullscreen(){
  if(document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(()=>tip('浏览器无法进入全屏'));
}
if(!document.fullscreenEnabled) $('#full').hidden=true;
$('#home').onclick=()=>go(0);
$('#roam').onclick=startWalk;
$('#photo').onclick=()=>{if(walking){stop();openPhoto(currentRoom);}};
$('#reset').onclick=resetView;
$('#play').onclick=toggle;
$('#next').onclick=()=>step(1);
$('#prev').onclick=()=>step(-1);
$('#speed').onclick=()=>{
  speed=({1:1.5,1.5:2,2:.75,.75:1})[speed];
  $('#speed').textContent=speed+'×';
};
$('#mini').onclick=$('#openPlan').onclick=showMap;
$('#help').onclick=()=>{pause();help.showModal();};
$('#focus').onclick=()=>clean(true);
$('#show').onclick=()=>clean(false);
$('#full').onclick=fullscreen;
$('#original').onclick=()=>{
  const original=$('#map img').hidden;
  $('#map img').hidden=!original;
  $('#plan').hidden=original;
  $('#original').textContent=original?'返回选房':'查看原图';
  $('#map p').hidden=original;
};
for(const dialog of [map,help]) {
  dialog.querySelector('.close').onclick=()=>dialog.close();
  dialog.onclick=e=>{if(e.target===dialog) {
    const b=dialog.getBoundingClientRect();
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom) dialog.close();
  }};
}
stage.onpointerdown=e=>{
  if(e.button!==0 || currentRoom<0 || pointers.size>1) return;
  stop();stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,[e.clientX,e.clientY]);
};
stage.onpointermove=e=>{
  const p=pointers.get(e.pointerId); if(!p)return;
  if(pointers.size===2){
    const other=[...pointers].find(([id])=>id!==e.pointerId)[1];
    const old=distance(p,other),now=distance([e.clientX,e.clientY],other);
    if(now>4 && old>4)fieldOfView=clamp(fieldOfView*old/now,52,103);
  }else{
    yaw-=(e.clientX-p[0])*57.3/focalLength;
    pitch=clamp(pitch+(e.clientY-p[1])*57.3/focalLength,-73,73);
  }
  pointers.set(e.pointerId,[e.clientX,e.clientY]);schedule();
};
stage.onlostpointercapture=stage.onpointerup=stage.onpointercancel=e=>{pointers.delete(e.pointerId);schedule();};
stage.addEventListener('wheel',e=>{
  e.preventDefault();
  if(currentRoom<0) return;
  stop();fieldOfView=clamp(fieldOfView+e.deltaY*.027,52,103);
},{passive:false});
joystick.onpointerdown=e=>{
  if(!walking)return;
  stop();joystick.setPointerCapture(e.pointerId);joystick.onpointermove(e);
};
joystick.onpointermove=e=>{
  if(!joystick.hasPointerCapture(e.pointerId))return;
  const r=joystick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
  const k=Math.max(30,Math.hypot(x,y));
  stick=[x/k,y/k];
  joystick.firstElementChild.style.transform='translate('+stick[0]*28+'px,'+stick[1]*28+'px)';
  schedule();
};
joystick.onlostpointercapture=joystick.onpointercancel=joystick.onpointerup=()=>{
  stick=[0,0];bob=0;joystick.firstElementChild.style.transform='';schedule();
};
window.addEventListener('keydown',e=>{
  if(e.ctrlKey || e.altKey || e.metaKey || help.open) return;
  const k=e.key.toLowerCase();
  if(map.open && k!=='m')return;
  if(k===' ' && e.target.matches('button:focus-visible') && e.target.id!=='play')return;
  if(['w','a','s','d','arrowleft','arrowright','arrowup','arrowdown'].includes(k)){
    e.preventDefault();
    if(k.length===1 && !walking){startWalk();if(!walking)return;}
    if(!e.repeat){stop();keys.add(k);}
    return;
  }
  const fn={' ':toggle,'m':showMap,'h':()=>clean($('#show').hidden),'r':resetView,
    'f':document.fullscreenEnabled?fullscreen:null,'escape':()=>clean(false)}[k];
  if(fn && !e.repeat){e.preventDefault();fn();}
});
window.addEventListener('keyup',e=>{keys.delete(e.key.toLowerCase());if(!keys.size)bob=0;schedule();});
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
window.addEventListener('resize',schedule);
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();
  renderer=createSoftwareRenderer();
  if(activeImage) renderer.setImage(activeImage,true);
  if(!walking){switchSurface(false);schedule();}
});
walkCanvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();drawWalk=null;
  if(walking) {stop();openPhoto(currentRoom);tip('3D 渲染中断，已切回全景');}
});
openPhoto(0);
