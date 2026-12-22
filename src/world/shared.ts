import * as THREE from 'three';

/** Значения, общие для всех шейдеров мира. Обновляются раз в кадр в world.ts. */
export const shared = {
  uTime: { value: 0 },
  /** Точка на земле, куда смотрит камера. */
  uFocus: { value: new THREE.Vector3() },
  /** 0 — акт 1 (дождь), 1 — акт 2 (золотой рассвет). */
  uAct: { value: 0 },
  /** Цвет неба для отражений, линейный. */
  uSkyLight: { value: new THREE.Color(0x9fc4e8) },
  /** Направление ветра в плоскости земли. */
  uWind: { value: new THREE.Vector2(0.92, 0.38) },
  /** 1 — включена постобработка (post.ts): свои шейдеры пересчитывают цвет через toScene. */
  uPost: { value: 0 },
  /** 0.6 / экспозиция: нужно toScene для обратной тональной кривой. */
  uExposureInv: { value: 0.6 },
};

/** Линейный цвет для вставки в шейдер. */
export function glsl(hex: number): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

/** Раскачивает растения ветром. strength — отклонение верхушки на метр высоты. */
export function addWind(material: THREE.Material, key: string, strength: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float windPhase = instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.07;
        #else
          float windPhase = 0.0;
        #endif
        float windH = max(position.y, 0.0) * ${strength.toFixed(4)};
        float gust = 0.6 + 0.4 * sin(uTime * 0.37 + windPhase * 0.6);
        transformed.x += (sin(uTime * 1.3 + windPhase) * gust + sin(uTime * 3.1 + position.y + position.z) * 0.18) * windH;
        transformed.z += cos(uTime * 1.05 + windPhase * 1.3) * gust * windH * 0.6;`,
      );
  };
  material.customProgramCacheKey = () => key;
}
