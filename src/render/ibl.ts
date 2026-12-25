import * as THREE from 'three';

export interface StudioIBL {
  texture: THREE.Texture;
  dispose(): void;
}

/**
 * 程序化「微缩建筑摄影 / Tiny Glade 晴空棚拍」预过滤环境光（PMREM）：
 * 零外部 HDR 贴图依赖，用真实清澈的天顶蔚蓝渐变 + 克制的大地漫反射底面 + 高动态暖阳高光板 + 冷调天光侧补光板，
 * 为陶瓦、木梁、黄铜铁艺、石基与灰泥墙提供真实的 GGX 微镜面高光与层次分明的漫反射环境光。
 */
export function createWarmStudioIBL(renderer: THREE.WebGLRenderer): StudioIBL {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(20, 32, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        // 真实大地反照率（~0.36）：避免向上泛白把屋檐底面与墙根阴影洗平
        vec3 ground = vec3(0.38, 0.34, 0.28);
        vec3 horizon = vec3(0.92, 0.92, 0.89);
        vec3 zenith = vec3(0.36, 0.56, 0.86);
        vec3 col = mix(horizon, zenith, smoothstep(0.0, 0.72, h));
        col = mix(ground, col, smoothstep(-0.32, 0.04, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // 高动态暖阳主高光板（紧凑立体角：在陶瓦、黄铜、漆木与水面上拉出精致锐利的微距高光）
  const keyGeo = new THREE.PlaneGeometry(8.5, 6.0);
  const keyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.4, 3.0, 2.45),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const keyCard = new THREE.Mesh(keyGeo, keyMat);
  keyCard.position.set(10, 11.5, 8.5);
  keyCard.lookAt(0, 0, 0);
  envScene.add(keyCard);

  // 清澈冷调天光补光板（背光侧：赋予建筑阴影面干净通透的空气冷蓝层次，拒绝死黑与粉白糊感）
  const fillGeo = new THREE.PlaneGeometry(13, 8.5);
  const fillMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.76, 0.94, 1.26),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const fillCard = new THREE.Mesh(fillGeo, fillMat);
  fillCard.position.set(-10.5, 7.5, -9.5);
  fillCard.lookAt(0, 0, 0);
  envScene.add(fillCard);

  // 克制的暖石/草木地面微反光板
  const bounceGeo = new THREE.PlaneGeometry(14, 14);
  const bounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.46, 0.41, 0.33),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const bounceCard = new THREE.Mesh(bounceGeo, bounceMat);
  bounceCard.position.set(0, -11, 0);
  bounceCard.lookAt(0, 0, 0);
  envScene.add(bounceCard);

  let rt: THREE.WebGLRenderTarget;
  try {
    rt = pmrem.fromScene(envScene, 0.035);
  } finally {
    domeGeo.dispose();
    domeMat.dispose();
    keyGeo.dispose();
    keyMat.dispose();
    fillGeo.dispose();
    fillMat.dispose();
    bounceGeo.dispose();
    bounceMat.dispose();
    pmrem.dispose();
  }

  return {
    texture: rt.texture,
    dispose() {
      rt.dispose();
    },
  };
}
