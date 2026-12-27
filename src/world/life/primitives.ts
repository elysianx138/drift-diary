import * as THREE from 'three';
import { cyl, GeoBuilder, sphere, T } from '../../core/geo';
import { M } from '../../render/materials';

export function evalQuadBezier(p0: THREE.Vector2, p1: THREE.Vector2, p2: THREE.Vector2, t: number, outPos: THREE.Vector2, outTan: THREE.Vector2): void {
  const u = 1 - t;
  outPos.x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
  outPos.y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;
  outTan.x = 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  outTan.y = 2 * u * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  const l = Math.hypot(outTan.x, outTan.y) || 1;
  outTan.x /= l;
  outTan.y /= l;
}

let carBeamMat: THREE.MeshBasicMaterial | null = null;
export function getCarBeamMat(): THREE.MeshBasicMaterial {
  if (!carBeamMat) {
    if (typeof document === 'undefined') {
      carBeamMat = new THREE.MeshBasicMaterial({ color: '#ffefb8', transparent: true, opacity: 0.35, depthWrite: false });
      return carBeamMat;
    }
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(64, 16, 4, 64, 72, 60);
    grd.addColorStop(0, 'rgba(255, 240, 190, 0.52)');
    grd.addColorStop(0.55, 'rgba(255, 232, 168, 0.2)');
    grd.addColorStop(1, 'rgba(255, 232, 168, 0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    carBeamMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }
  return carBeamMat;
}

export function makeHeartMesh(yOffset = 0.92): THREE.Mesh {
  const b = new GeoBuilder();
  b.add(sphere(0.044, 7, 5), { m: T(-0.026, 0.02, 0), color: '#ff7d9c' });
  b.add(sphere(0.044, 7, 5), { m: T(0.026, 0.02, 0), color: '#ff7d9c' });
  b.add(cyl(0.052, 0.004, 0.065, 8), { m: T(0, -0.015, 0), color: '#ff7d9c' });
  const m = new THREE.Mesh(b.build(), M.plaster);
  m.position.set(0, yOffset, 0);
  m.visible = false;
  return m;
}

const moodMatCache = new Map<string, THREE.SpriteMaterial>();
export function getMoodMat(icon: string): THREE.SpriteMaterial {
  let mat = moodMatCache.get(icon);
  if (mat) return mat;
  if (typeof document === 'undefined') {
    mat = new THREE.SpriteMaterial({ color: '#fff8f2', transparent: true, opacity: 0.92, depthWrite: false });
    moodMatCache.set(icon, mat);
    return mat;
  }
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  // 软乎乎的奶油云朵气泡底座 + 小尾巴
  g.save();
  g.shadowColor = 'rgba(72, 48, 60, 0.2)';
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  g.fillStyle = 'rgba(255, 251, 245, 0.95)';
  g.beginPath();
  g.arc(64, 54, 38, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(52, 86);
  g.lineTo(64, 106);
  g.lineTo(76, 86);
  g.closePath();
  g.fill();
  g.restore();
  g.strokeStyle = 'rgba(240, 185, 195, 0.72)';
  g.lineWidth = 3.5;
  g.beginPath();
  g.arc(64, 54, 38, 0, Math.PI * 2);
  g.stroke();
  g.font = '46px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(icon, 64, 57);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  moodMatCache.set(icon, mat);
  return mat;
}

export function makeMoodSprite(icon = '✨', yOffset = 1.05): THREE.Sprite {
  const sp = new THREE.Sprite(getMoodMat(icon));
  sp.position.set(0, yOffset, 0);
  sp.scale.set(0.36, 0.36, 1);
  sp.visible = false;
  sp.renderOrder = 8;
  return sp;
}

/** 全局复用的柔和圆形接触阴影（Blob Shadow）：替掉 240+ 个碎零件动态阴影 Draw Call，手机端与远景更丝滑温润！ */
let _blobShadowGeo: THREE.PlaneGeometry | null = null;
let _blobShadowMat: THREE.MeshBasicMaterial | null = null;
export function makeBlobShadow(radius: number): THREE.Mesh {
  if (!_blobShadowGeo || !_blobShadowMat) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(54, 40, 36, 0.34)');
    grad.addColorStop(0.58, 'rgba(54, 40, 36, 0.16)');
    grad.addColorStop(1, 'rgba(54, 40, 36, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    _blobShadowGeo = new THREE.PlaneGeometry(1, 1);
    _blobShadowGeo.rotateX(-Math.PI / 2);
    _blobShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }
  const m = new THREE.Mesh(_blobShadowGeo, _blobShadowMat);
  m.scale.set(radius * 2, 1, radius * 2);
  m.position.y = 0.018;
  m.renderOrder = 1;
  return m;
}
