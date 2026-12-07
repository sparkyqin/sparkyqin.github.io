'use strict';

const rooms = [
  { key: 'living', name: '客厅', file: 'living-continuous-v2.webp', projection: 'sphere', yaw: -78, pitch: -12, exits: [[1, 1.79], [2, 136]] },
  { key: 'dining', name: '餐厅', file: 'dining-continuous-v2.webp', projection: 'sphere', yaw: -68, pitch: -18, exits: [[0, -152.04], [3, 14.97], [4, -56.5], [5, 117.49]] },
  { key: 'master', name: '主卧', file: 'master-continuous-v2.webp', projection: 'sphere', yaw: -91, pitch: -24, exits: [[0, -12.52], [6, -178.2]] },
  { key: 'guest', name: '次卧', file: 'guest-continuous-v2.webp', projection: 'sphere', yaw: -45, pitch: -14, exits: [[1, 152.92]] },
  { key: 'kitchen', name: '厨房', file: 'kitchen-continuous-v2.webp', projection: 'sphere', yaw: 18, pitch: -20, exits: [[1, 167.51]] },
  { key: 'bath', name: '卫生间', file: 'bath-continuous-v2.webp', projection: 'sphere', yaw: -19, pitch: -28, exits: [[1, -39.06]] },
  { key: 'balcony', name: '阳台', file: 'balcony-continuous-v2.webp', projection: 'sphere', yaw: -133.1, pitch: -12, exits: [[2, 46.9]] }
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
let fieldOfView = 78;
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
  return {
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
      const scale = Math.min(1, (pointers.size ? 720 : 1100) / Math.max(width, height));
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

function paint() {
  pendingFrame = 0;
  if (currentRoom < 0) return;
  const width = stage.clientWidth, height = stage.clientHeight;
  focalLength = Math.max(width, height) / 2 / Math.tan(radians(fieldOfView / 2));
  renderer.draw(width, height);
  for (const button of links.children) {
    const heading = radians(Number(button.dataset.angle) - yaw);
    const latitude = radians(-7);
    const x = Math.sin(heading) * Math.cos(latitude), y = -Math.sin(latitude), z = -Math.cos(heading) * Math.cos(latitude);
    const vertical = y * Math.cos(radians(pitch)) - z * Math.sin(radians(pitch));
    const depth = y * Math.sin(radians(pitch)) + z * Math.cos(radians(pitch));
    const left = width / 2 - focalLength * x / depth, top = height / 2 - focalLength * vertical / depth;
    button.hidden = depth >= -.01 || left < 40 || left > width - 40 || top < 100 || top > height - 120;
    button.style.left = left + 'px';
    button.style.top = top + 'px';
  }
}

function schedule() {
  if (!pendingFrame) pendingFrame = requestAnimationFrame(paint);
}

function loadImage(file) {
  if (imageCache.has(file)) return imageCache.get(file);
  const request = new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = file + '?v=rooms-continuous5';
  });
  imageCache.set(file, request);
  request.catch(() => imageCache.delete(file));
  return request;
}

async function enter(index, from = -1) {
  const ticket = ++loadTicket;
  const room = rooms[index];
  statusBox.hidden = false;
  statusBox.textContent = '正在打开' + room.name + '…';
  stage.setAttribute('aria-busy', 'true');
  try {
    const image = await loadImage(room.file);
    if (ticket !== loadTicket) return;
    renderer.setImage(image, room.projection === 'sphere');
    activeImage = image;
    currentRoom = index;
    const backDoor = room.exits.find(([target]) => target === from);
    const balconyArrival = backDoor && (room.key === 'balcony' || rooms[from].key === 'balcony');
    yaw = balconyArrival ? backDoor[1] + 180 : room.yaw;
    pitch = balconyArrival ? -12 : room.pitch || 0;
    fieldOfView = 78;
    pointers.clear();
    document.querySelector('h1').textContent = room.name;
    links.replaceChildren();
    for (const [target, angle] of room.exits) {
      const button = document.createElement('button');
      button.textContent = '↑ ' + rooms[target].name;
      button.setAttribute('aria-label', '前往' + rooms[target].name);
      button.dataset.angle = angle;
      button.onclick = () => enter(target, index);
      links.append(button);
    }
    [...navigation.children].forEach((button, i) => button.setAttribute('aria-current', String(index === i)));
    statusBox.hidden = true;
    stage.setAttribute('aria-busy', 'false');
    paint();
  } catch (error) {
    if (ticket !== loadTicket) return;
    statusBox.textContent = '图片加载失败，请点房间名称重试';
    stage.setAttribute('aria-busy', 'false');
  }
}

rooms.forEach((room, index) => {
  const button = document.createElement('button');
  button.textContent = room.name;
  button.onclick = () => enter(index);
  navigation.append(button);
});

stage.addEventListener('pointerdown', event => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  stage.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, [event.clientX, event.clientY]);
});

stage.addEventListener('pointermove', event => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  if (pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
    const before = Math.hypot(previous[0] - other[0], previous[1] - other[1]);
    const after = Math.hypot(event.clientX - other[0], event.clientY - other[1]);
    if (before > 5 && after > 5) fieldOfView = clamp(fieldOfView * before / after, 60, 90);
  } else {
    yaw -= (event.clientX - previous[0]) * 180 / Math.PI / focalLength;
    pitch = clamp(pitch + (event.clientY - previous[1]) * 180 / Math.PI / focalLength, -70, 70);
  }
  pointers.set(event.pointerId, [event.clientX, event.clientY]);
  schedule();
});

for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  stage.addEventListener(name, event => { pointers.delete(event.pointerId); schedule(); });
}

stage.addEventListener('wheel', event => {
  event.preventDefault();
  fieldOfView = clamp(fieldOfView + event.deltaY * .025, 60, 90);
  schedule();
}, { passive: false });

window.addEventListener('keydown', event => {
  if (document.querySelector('dialog').open || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!event.key.startsWith('Arrow')) return;
  event.preventDefault();
  yaw += event.key === 'ArrowRight' ? 5 : event.key === 'ArrowLeft' ? -5 : 0;
  pitch = clamp(pitch + (event.key === 'ArrowUp' ? 5 : event.key === 'ArrowDown' ? -5 : 0), -70, 70);
  schedule();
});

canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  canvas.hidden = true;
  softwareCanvas.hidden = false;
  renderer = createSoftwareRenderer();
  if (activeImage && currentRoom >= 0) {
    renderer.setImage(activeImage, rooms[currentRoom].projection === 'sphere');
    schedule();
  }
});

document.querySelector('#home').onclick = () => enter(0);
window.addEventListener('resize', schedule);
enter(0);
