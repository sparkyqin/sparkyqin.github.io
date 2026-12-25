'use strict';
// Dimensions are metres. Generate rounded edges and fabric upholstery once,
// keeping the walking view and the plan aligned to the same building shell.
function apartmentMesh() {
  const data=[];
  const materials={
    plaster:'f1e6d8',ceiling:'f9eee2',skirting:'bd9066',oak:'cf9e6d',frame:'574f42',glass:'ffffff',
    boards:'d7a77c',tile:'d2c5b6',linen:'dbc9b3',cotton:'fff7e9',sage:'a7a078',steel:'aaa6a1',
    porcelain:'faf6ef',white:'f3ebdf',dark:'3b3833',walnut:'9c6843',art:'809591',light:'fffaea'
  };
  const shades=Object.fromEntries(Object.entries(materials).map(([k,v])=>[k,v.match(/../g).map(n=>parseInt(n,16)/255)]));
  function box(x,z,y,w,d,h,mat,r=0,tilt=0) {
    const size=[w/2,h/2,d/2], center=[x,y,z], color=shades[mat];
    const type=['','boards','tile','oak','glass','linen','cotton','sage','art','light','walnut','steel'].indexOf(mat);
    const bevel=Math.min(r,...size), c=Math.cos(tilt), s=Math.sin(tilt);
    const coord=size.map(v=>bevel ? [-v,-v+bevel*.38,-v+bevel,v-bevel,v-bevel*.38,v] : [-v,v]);
    const n=coord[0].length;
    for(let a=0;a<3;a++) for(const sign of [-1,1]) {
      const b=(a+1)%3,k=(a+2)%3, grid=[];
      for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
        const p=[];p[a]=sign*size[a];p[b]=coord[b][i];p[k]=coord[k][j];
        const q=p.map((v,l)=>Math.max(-size[l]+bevel,Math.min(size[l]-bevel,v)));
        const L=bevel ? Math.hypot(...p.map((v,l)=>v-q[l])) : 1;
        const normal=p.map((v,l)=>bevel?(v-q[l])/L:(l===a?sign:0));
        const pos=q.map((v,l)=>v+normal[l]*bevel);
        for(const v of [pos,normal]) [v[0],v[1]]=[v[0]*c-v[1]*s,v[0]*s+v[1]*c];
        grid.push([...pos.map((v,l)=>v+center[l]),...normal,...color,type,p[b]/size[b],p[k]/size[k]]);
        if(i && j) {
          const t=grid.length-1;
          for(const m of [t-n-1,t-1,t,t-n-1,t,t-n]) data.push(...grid[m]);
        }
      }
    }
  }
  function disc(x,z,y,r,h,m,front=false) {
    for(let i=0;i<28;i++) {
      const edge=(j,s,flat,rad=r)=>{
        const a=j*Math.PI/14, u=Math.cos(a),v=Math.sin(a);
        const vertex=front?[x+rad*u,y+rad*v,z+s*h/2]:[x+rad*u,y+s*h/2,z+rad*v];
        const N=front?(flat?[0,0,s]:[u,v,0]):(flat?[0,s,0]:[u,0,v]);
        return [...vertex,...N,...shades[m],m==='light'?9:0,u,v];
      };
      for(const s of [-1,1]) data.push(...edge(i,s,true,0),...edge(i,s,true),...edge(i+1,s,true));
      for(const [j,s] of [[0,1],[1,1],[1,-1],[0,1],[0,-1],[1,-1]]) data.push(...edge(i+j,s,false));
    }
  }
  for(const {l,r,t,b,y,h,kind} of shell) {
    if(kind==='glass' && t>13 && b<14) continue;
    if(kind==='glass' && r-l>1){
      // Model the rails separately so they parallax against the foliage.
      const z=(t+b)/2+(t>5?-.055:.055);
      box((l+r)/2,z,1.19,r-l,.048,.047,'frame');
      for(let i=y+.13;i<1.17;i+=.14) box((l+r)/2,z,i,r-l,.015,.013,'frame');
    }
    box((l+r)/2,(t+b)/2,(y+h)/2,r-l,b-t,h-y,kind);
  }
  // Living room
  box(.58,7.46,.21,.92,2.55,.2,'oak',.04);
  box(.255,7.46,.64,.29,2.55,.72,'linen',.11);
  for(const z of [6.24,8.68]) box(.60,z,.48,1.02,.19,.56,'linen',.082);
  for(const z of [6.66,7.46,8.26]) {
    box(.69,z,.43,.76,.786,.22,'linen',.085);
    box(.43,z,.77,.26,.8,.54,'linen',.12,.13);
  }
  box(.69,8.31,.75,.21,.47,.46,'sage',.103,.27);
  box(.69,6.69,.74,.22,.46,.44,'cotton',.105,.24);
  box(4.3,8.35,.32,.36,1.86,.46,'walnut',.024);
  for(let i=0;i<39;i++) box(4.115,7.46+i*.047,.31,.034,.037,.41,'oak',.008);
  box(4.29,8.35,.554,.39,1.87,.035,'oak',.014);
  box(4.465,8.33,1.31,.038,1.38,.81,'dark');
  box(4.44,8.33,1.31,.018,1.34,.77,'art');
  for(let i=0;i<13;i++) box(.15+i*.024,9.54+.04*Math.cos(i*1.55),1.28,.047,.07,2.53,'cotton',.023);
  // Dining room and entry
  box(1.6,4.3,.755,1.2,.76,.058,'oak',.028);
  for(const x of [1.1,2.1]) for(const z of [4.02,4.58]) box(x,z,.37,.055,.055,.74,'oak',.014);
  for(const x of [1.27,1.93]) for(const dir of [-1,1]) {
    const z=4.3+dir*.56;
    box(x,z,.45,.43,.43,.065,'oak',.03);
    box(x,z+dir*.17,.69,.42,.055,.43,'oak',.026);
    for(const dx of [-.16,.16]) for(const dz of [-.16,.16]) box(x+dx,z+dz,.23,.032,.032,.44,'oak',.01);
  }
  box(.32,3.88,1.18,.43,1.10,2.32,'white',.012);
  box(4.455,3.94,1.06,.05,.90,2.12,'oak');
  box(4.41,4.18,1.02,.06,.15,.028,'dark',.012);
  function bed(x,z,w,d,side) {
    box(x,z,.22,w,d,.28,'oak',.045);
    box(x,z,.43,w-.03,d-.03,.24,'cotton',.095);
    box(x,z,.54,w+.05,d+.05,.18,'cotton',.089);
    box(side?x-w/2+.03:x,side?z:z-d/2+.03,.70,side?.1:w+.05,side?d+.05:.1,.94,'linen',.045);
    for(const off of side?[-.345,.345]:[0]) box(side?x-w/2+.35:x,side?z+off:z-d/2+.35,.68,side?.42:.62,side?.62:.42,.19,'cotton',.094);
    box(side?x+.42:x,side?z:z+.43,.625,side?.50:w+.06,side?d+.06:.5,.038,'sage',.018);
  }
  bed(3.10,11.40,2,1.5,true);
  bed(2.45,1.4,1.12,1.98,false);
  box(5.08,11.74,1.2,.58,1.90,2.36,'white',.015);
  for(const z of [11.265,12.215]) {
    box(4.78,z,1.20,.025,.94,2.32,'white',.009);
    box(4.751,11.74+(z-11.74)*.12,1.1,.04,.027,.38,'oak',.01);
  }
  box(3.68,.43,.74,1.04,.50,.045,'oak',.018);
  for(const x of [3.23,4.13]) box(x,.43,.37,.026,.45,.71,'white');
  disc(3.68,1.03,.44,.20,.06,'oak');
  for(const x of [3.55,3.81]) box(x,1.03,.22,.04,.25,.41,'oak');
  // Kitchen
  box(1.36,1.94,.43,.58,2.12,.82,'white');
  for(const z of [1.15,1.68,2.21,2.74]) box(1.055,z,.45,.027,.518,.73,'white',.008);
  box(1.33,1.94,.865,.65,2.16,.05,'porcelain',.012);
  box(1.33,2.63,.894,.42,.46,.012,'steel');
  box(1.33,2.63,.902,.34,.38,.01,'dark');
  disc(1.55,2.63,1.02,.016,.25,'steel');
  box(1.45,2.63,1.14,.22,.035,.035,'steel',.012);
  box(1.33,1.22,.9,.46,.48,.015,'dark');
  for(const z of [1.10,1.36]) disc(1.33,z,.912,.09,.002,'frame');
  box(1.43,1.93,1.91,.44,1.93,.72,'white');
  for(const z of [1.28,1.93,2.58]) box(1.195,z,1.91,.02,.64,.71,'white',.005);
  // Bathroom and balcony
  box(5.62,6.03,.47,.76,.43,.57,'oak',.018);
  box(5.62,6.02,.78,.8,.46,.055,'porcelain',.018);
  box(5.62,6.02,.815,.56,.33,.075,'porcelain',.037);
  box(5.62,6.02,.855,.38,.21,.005,'steel');
  box(5.62,5.83,1.38,.69,.012,.72,'steel');
  disc(5.87,5.94,.94,.014,.26,'steel');
  box(6.56,6.85,.24,.35,.50,.45,'porcelain',.16);
  box(6.56,6.78,.43,.41,.57,.18,'porcelain',.089);
  box(6.56,6.76,.525,.36,.49,.035,'white',.017);
  box(6.56,7.1,.61,.38,.18,.58,'porcelain',.055);
  disc(6.80,6,1.30,.013,1.55,'steel');
  disc(6.70,6,2.03,.10,.024,'steel');
  box(2.43,13.80,.45,.61,.62,.87,'porcelain',.03);
  disc(2.43,14.12,.43,.21,.02,'steel',true);
  disc(2.43,14.14,.43,.165,.025,'dark',true);
  box(2.60,14.115,.78,.18,.02,.072,'dark');
  for(const [x,z] of views) disc(x,z,2.61,.22,.035,'light');
  return new Float32Array(data);
}

// Contact shadows at three scales, baked once from the collision footprints.
function contactMap() {
  const c=document.createElement('canvas');
  c.width=512;c.height=1024;
  const ctx=c.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,512,1024);
  for(const [blur,opacity] of [[25,.25],[7,.25],[2,.22]]) {
    ctx.filter='blur('+blur+'px)';
    ctx.fillStyle='rgba(40,18,4,'+opacity+')';
    ctx.beginPath();
    for(const {l,r,t,b} of barriers) ctx.rect(32+64*l,32+64*t,64*(r-l),64*(b-t));
    ctx.fill();
  }
  return c;
}
function createWalker(surface) {
  const gl=surface.getContext('webgl',{alpha:false,antialias:true});
  if(!gl) throw Error('WebGL unavailable');
  const program=gl.createProgram();
  function shader(type,source){
    const s=gl.createShader(type);
    gl.shaderSource(s,source); gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  shader(gl.VERTEX_SHADER,`
    attribute vec3 pos,normal,color,info;
    varying vec3 P,N,C,M;
    uniform vec3 eye;
    uniform vec2 look,scale;
    void main(){
      P=pos; N=normal; C=color; M=info;
      vec3 p=pos-eye;
      float x=cos(look.x)*p.x+sin(look.x)*p.z;
      float f=sin(look.x)*p.x-cos(look.x)*p.z;
      float y=cos(look.y)*p.y-sin(look.y)*f;
      float z=sin(look.y)*p.y+cos(look.y)*f;
      gl_Position=vec4(vec2(x,y)*scale,z*1.003-.06,z);
    }`);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    varying vec3 P,N,C,M;
    uniform sampler2D shadows,leaves;
    uniform vec3 eye;
    uniform float garden;
    float hash(vec2 p){
      vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 p) {
      vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    float windowLight(vec2 p,vec2 center,vec2 width) {
      vec2 delta=(p-center)/width;
      return 1./(1.+dot(delta,delta));
    }
    void main(){
      vec3 n=normalize(N),v=normalize(eye-P),base=C;
      vec2 p=P.xz;
      float mat=floor(M.x+.5);
      float grain=hash(gl_FragCoord.xy)-.5;
      if(mat==4.){
        vec2 uv=vec2(M.y,-M.z)*.5+.5;
        if(abs(n.x)>.5) uv=vec2(M.z,-M.y)*.5+.5;
        if(n.z<0.) uv.x=1.-uv.x;
        // Sample only the unobstructed trees in the original architectural atlas.
        // The middle stile hides the boundary between the two window panes.
        float right=step(.5,uv.x);
        float u=fract(uv.x*2.);
        float shift=abs(n.x)>.5?v.z:v.x*sign(n.z);
        vec2 view=vec2(.5+.58*(u-.5)-.20*shift,.5+.56*(uv.y-.5)+.21*v.y);
        vec2 st=vec2(mix(.659+.146*view.x,.832+.165*view.x,right),.012+.477*view.y);
        vec3 sky=texture2D(leaves,st).rgb;
        gl_FragColor=vec4(mix(vec3(.91,.94,.84),sky*vec3(.93,.9,.86)+vec3(.16,.15,.13),garden),1.);return;
      }
      if(mat==9.) {gl_FragColor=vec4(C,1.);return;}
      if(mat==1.||mat==3.||mat==10.){
        vec2 board=abs(n.y)>.6?p:vec2(abs(n.x)>.6?P.z:P.x,P.y);
        if(mat==1.){
          vec2 q=vec2(p.x/.175,p.y/1.32);
          q.y+=hash(vec2(floor(q.x),0.));
          vec2 seam=abs(fract(q)-.5);
          base*=.963+.078*hash(floor(q))-.125*smoothstep(.49,.5,max(seam.x,seam.y*.987));
        }
        float g=board.x+noise(board*vec2(4.,1.))*.028;
        base*=.89+.14*noise(vec2(g*64.,board.y*3.))+.08*noise(vec2(g*410.,board.y*13.));
      }else if(mat==2.){
        vec2 t=abs(fract(p/.60)-.5);
        base*=.96+.07*noise(p*6.)-.14*smoothstep(.493,.5,max(t.x,t.y));
      }else if(mat==5.||mat==6.||mat==7.){
        base*=.97+.05*noise(vec2(P.x+P.y,P.z)*105.)+.03*grain;
        if(p.x<1.18 && p.y>6. && p.y<9.){
          float cushion=exp(-13.*abs(P.y-.54))*.16+.115*exp(-14.*abs(P.x-.55));
          base*=1.-cushion;
        }
        base=mix(base,vec3(1.,.94,.86),.16*pow(1.-max(0.,dot(n,v)),3.));
      }else if(mat==8.){
        vec2 q=M.zy*.5+.5;
        if(q.x>.15+floor(q.y*7.)*.115 && q.x<.9 && q.y<.8 && q.y>.15) base=vec3(.96,.9,.81);
      }else if(mat==11.) base*=.8+.35*smoothstep(.1,.8,v.y+v.z*.36+.45);
      float day=windowLight(p,vec2(1.,9.68),vec2(1.5,1.9))+windowLight(p,vec2(3.2,0.),vec2(1.7,1.6))+
          windowLight(p,vec2(3.7,14.8),vec2(2.,2.5))+windowLight(p,vec2(.6,.8),vec2(.8,1.3));
      float ao=texture2D(shadows,(p+.5)/vec2(8.,16.)).r;
      float bounce=.84+.105*n.y+.047*n.x+.032*n.z+.155*day;
      bounce*=1.-.19*exp(-5.*P.y)-.11*exp(-6.*(2.65-P.y));
      bounce*=mix(ao,1.,smoothstep(0.,.65,P.y));
      if(P.y<.01) bounce*=1.16;
      if(abs(n.y)<.7) bounce*=1.-.1*pow(max(abs(M.y),abs(M.z)),7.);
      vec2 sun=p+vec2(-.72,1.)*(1.65-P.y);
      float sunPatch=(1.-smoothstep(.62,.85,abs(sun.x-1.)))*(1.-smoothstep(.68,.91,abs(sun.y-9.65)))
            +(1.-smoothstep(1.18,1.6,abs(sun.x-3.72)))*(1.-smoothstep(.8,1.2,abs(sun.y-14.8)));
      float leaf=smoothstep(.35,.72,.55*noise(sun*8.)+.45*noise(sun*23.));
      vec3 light=vec3(1.03,.995,.97)*bounce+vec3(1.,.86,.64)*sunPatch*leaf*max(0.,dot(n,normalize(vec3(-.72,1.,1.))))*.75;
      gl_FragColor=vec4(base*light+.013*grain,1.);
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const mesh=apartmentMesh(), count=mesh.length/12;
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,mesh,gl.STATIC_DRAW);
  ['pos','normal','color','info'].forEach((name,i)=>{
    const a=gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,48,i*12);
  });
  const u=name=>gl.getUniformLocation(program,name);
  function texture(name,unit,source) {
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    for(const k of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER]) gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
    gl.uniform1i(u(name),unit);
  }
  texture('shadows',0,contactMap());
  texture('leaves',1,document.createElement('canvas'));
  loadImage('balcony.jpg').then(image=>{
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    gl.uniform1f(u('garden'),1); schedule();
  }).catch(()=>{});
  const eye=u('eye'),look=u('look'),scale=u('scale');
  return (width,height,position,bob)=>{
    const ratio=Math.min(devicePixelRatio||1,1.5,1650/Math.max(width,height));
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if(surface.width!==w || surface.height!==h) {surface.width=w; surface.height=h;gl.viewport(0,0,w,h);}
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(eye,position[0],1.50+bob,position[1]);
    gl.uniform2f(look,radians(yaw),radians(pitch));
    gl.uniform2f(scale,2*focalLength/width,2*focalLength/height);
    gl.drawArrays(gl.TRIANGLES,0,count);
  };
}
