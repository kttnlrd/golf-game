// The cup, flagstick and a flag that turns downwind and flutters; scaled up with distance so
// it reads from the tee. The flutter is a wave along the cloth computed in the vertex shader
// from the time and wind speed (the same wave the original moved on the CPU each frame, its
// normals left flat as they were), so no vertex upload a frame.
import * as THREE from 'three';
import type { Course, XZ } from '../game/types';

export interface Flag {
  group: THREE.Group;
  update(t: number, wind: XZ, cameraPos: THREE.Vector3): void;
  /** The cup's radius in metres (the round's difficulty); the hole and its rim follow. */
  setCupRadius(radius: number): void;
}

export function createFlag(course: Course): Flag {
  const { pin } = course.hole,
    y = course.heightAt(pin.x, pin.z),
    group = new THREE.Group();
  group.position.set(pin.x, y, pin.z);
  // the cup: a unit hole and a pale rim round it, scaled to the cup radius (true size, not
  // grown with distance like the flag); the stick stands in its middle
  const cup = new THREE.Group(),
    hole = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: `#111` })),
    rim = new THREE.Mesh(new THREE.RingGeometry(1, 1.14, 32), new THREE.MeshBasicMaterial({ color: `#e9efe0` }));
  hole.rotation.x = rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.001;
  cup.add(hole, rim);
  cup.position.y = 0.012;
  group.add(cup);
  let cupRadius = 0.054;
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.3, 6), new THREE.MeshLambertMaterial({ color: `#f4f4f4` }));
  stick.position.y = 1.15;
  stick.castShadow = true;
  group.add(stick);
  const clothGeo = new THREE.PlaneGeometry(0.6, 0.4, 8, 3).translate(0.3, 0, 0),
    wave = { uTime: { value: 0 }, uSpeed: { value: 0 } },
    clothMat = new THREE.MeshLambertMaterial({ color: `#e63b2e`, side: 2 });
  clothMat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, wave);
    shader.vertexShader = shader.vertexShader
      .replace(`#include <common>`, `#include <common>
uniform float uTime, uSpeed;`)
      .replace(
        `#include <begin_vertex>`,
        `vec3 transformed = vec3(position);
        // flutter: a wave travelling out along the cloth, growing towards the free edge
        transformed.z = sin(position.x * 9.0 - uTime * (4.0 + uSpeed)) * (0.04 + uSpeed * 0.008) * (position.x / 0.6);`,
      );
  };
  const cloth = new THREE.Mesh(clothGeo, clothMat),
    pivot = new THREE.Group();
  pivot.position.y = 2.1;
  pivot.add(cloth);
  group.add(pivot);
  return {
    group,
    update(t, wind, cameraPos) {
      const speed = Math.hypot(wind.x, wind.z);
      pivot.rotation.y = speed > 0.1 ? Math.atan2(-wind.z, wind.x) : 0;
      wave.uTime.value = t;
      wave.uSpeed.value = speed;
      const d = cameraPos.distanceTo(group.position);
      group.scale.setScalar(Math.max(1, d / 45));
      cup.scale.setScalar(cupRadius / group.scale.x);
    },
    setCupRadius(radius) {
      cupRadius = radius;
      cup.scale.setScalar(cupRadius / group.scale.x);
    },
  };
}
