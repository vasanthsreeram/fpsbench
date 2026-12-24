// Short-lived light: bullets, muzzle flashes, sparks and the rings of a kill or a respawn.
import * as THREE from 'three';

const SPARKS = 700;
function dot() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const f = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  f.addColorStop(0, '#fff');
  f.addColorStop(0.4, '#ccc');
  f.addColorStop(1, '#000');
  g.fillStyle = f;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

const GLOW = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.translate(64, 64);
  const f = g.createRadialGradient(0, 0, 0, 0, 0, 60);
  f.addColorStop(0, 'rgba(255,255,255,1)');
  f.addColorStop(0.25, 'rgba(255,226,150,0.85)');
  f.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = f;
  for (let i = 0; i < 7; i++) {
    g.rotate((Math.PI * 2) / 7);
    g.beginPath();
    g.moveTo(-9, 0);
    g.lineTo(0, -(i % 2 ? 62 : 42));
    g.lineTo(9, 0);
    g.fill();
  }
  g.beginPath();
  g.arc(0, 0, 24, 0, 7);
  g.fill();
  return new THREE.CanvasTexture(c);
}

export class Effects {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.shots = [];
    this.free = [];
    this.rings = [];
    this.flashes = [];
    this.flashMap = flashTexture();
    this.beam = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5);
    this.ring = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
    this.column = new THREE.CylinderGeometry(0.5, 0.5, 1, 24, 1, true).translate(0, 0.5, 0);
    // Bright at the feet, gone at the top
    const fade = Float32Array.from(this.column.attributes.position.array, (_, i) => (this.column.attributes.position.array[i - (i % 3) + 1] > 0.5 ? 0 : 1));
    this.column.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    this.light = new THREE.PointLight('#ffc070', 0, 9, 1.6);
    this.group.add(this.light);

    const g = new THREE.BufferGeometry();
    this.spot = new Float32Array(SPARKS * 3);
    this.tint = new Float32Array(SPARKS * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.spot, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.tint, 3).setUsage(THREE.DynamicDrawUsage));
    this.sparks = Array.from({ length: SPARKS }, () => ({ life: 0, max: 1, v: new THREE.Vector3(), c: new THREE.Color() }));
    this.next = 0;
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.07, map: dot(), vertexColors: true, ...GLOW }));
    this.points.frustumCulled = false;
    this.group.add(this.points);
  }

  spark(p, v, color, life, power = 2.5) {
    const i = this.next;
    this.next = (i + 1) % SPARKS;
    const s = this.sparks[i];
    s.life = s.max = life;
    s.v.copy(v);
    s.c.set(color).multiplyScalar(power);
    this.spot.set([p.x, p.y, p.z], i * 3);
  }

  shot(from, to, color, hit) {
    const s = this.free.pop() || this.makeShot();
    s.from.copy(from);
    s.to.copy(to);
    s.len = from.distanceTo(to);
    s.age = 0;
    s.trail.material.color.set(color).multiplyScalar(1.6);
    s.group.position.copy(from);
    s.group.lookAt(to);
    s.group.visible = true;
    this.shots.push(s);
    const back = new THREE.Vector3().subVectors(from, to).normalize();
    const v = new THREE.Vector3();
    for (let i = 0; i < (hit ? 16 : 9); i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).multiplyScalar(hit ? 5 : 4).addScaledVector(back, 1.5 + Math.random() * 2);
      this.spark(to, v, hit ? color : '#ffcf8a', 0.18 + Math.random() * 0.3);
    }
  }

  makeShot() {
    const group = new THREE.Group();
    const head = new THREE.Mesh(this.beam, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.2, 3), ...GLOW }));
    const trail = new THREE.Mesh(this.beam, new THREE.MeshBasicMaterial({ ...GLOW }));
    group.add(head, trail);
    this.group.add(group);
    return { group, head, trail, from: new THREE.Vector3(), to: new THREE.Vector3(), len: 1, age: 0 };
  }

  flash(p, size) {
    let f = this.flashes.find((x) => x.life <= 0);
    if (!f) {
      f = { life: 0, sprite: new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashMap, color: new THREE.Color(3.4, 2.7, 1.8), ...GLOW })) };
      this.group.add(f.sprite);
      this.flashes.push(f);
    }
    f.life = 0.055;
    f.sprite.visible = true;
    f.sprite.position.copy(p);
    f.sprite.scale.setScalar(size * (0.8 + Math.random() * 0.5));
    f.sprite.material.rotation = Math.random() * 6;
    this.light.position.copy(p);
    this.light.intensity = size < 0.2 ? 6 : 22;
  }

  burst(at, color, headshot) {
    this.addRing(at, color, 2.6, 0.7);
    if (headshot) this.addRing(at, '#ffd76a', 3.6, 0.9);
    const p = new THREE.Vector3(at.x, at.y + (headshot ? 1.55 : 1.1), at.z);
    const v = new THREE.Vector3();
    for (let i = 0; i < 46; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(1.5 + Math.random() * 5);
      this.spark(p, v, i % 3 ? color : '#fff2d0', 0.4 + Math.random() * 0.6, 3);
    }
  }

  spawn(at, color) {
    this.addRing(at, color, 1.5, 0.6);
    const m = new THREE.Mesh(this.column, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.8), vertexColors: true, side: THREE.DoubleSide, ...GLOW }));
    m.position.copy(at);
    this.group.add(m);
    this.rings.push({ m, age: 0, life: 0.55, column: true });
  }

  addRing(at, color, size, life) {
    const m = new THREE.Mesh(this.ring, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), side: THREE.DoubleSide, ...GLOW }));
    m.position.set(at.x, at.y + 0.05, at.z);
    this.group.add(m);
    this.rings.push({ m, age: 0, life, size });
  }

  update(dt) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.age += dt;
      // The bright head flies out, and a thin trail in the shooter's color fades behind it.
      const at = Math.min(s.len, 1.2 + s.age * 260);
      const head = Math.min(at, 2.2);
      s.head.visible = s.age < s.len / 260 + 0.02;
      s.head.position.z = at;
      s.head.scale.set(0.034, 0.034, head);
      s.trail.position.z = at;
      s.trail.scale.set(0.018, 0.018, at);
      s.trail.material.opacity = Math.max(0, 0.75 - s.age * 3);
      if (s.age > 0.26) {
        s.group.visible = false;
        this.free.push(s);
        this.shots.splice(i, 1);
      }
    }
    for (const f of this.flashes) {
      f.life -= dt;
      if (f.life <= 0) f.sprite.visible = false;
    }
    this.light.intensity *= Math.exp(-dt * 22);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const u = r.age / r.life;
      if (u >= 1) {
        this.group.remove(r.m);
        r.m.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const out = 1 - (1 - u) ** 3;
      if (r.column) r.m.scale.set(1.1 - out * 0.7, 2.6, 1.1 - out * 0.7);
      else r.m.scale.setScalar(0.2 + out * r.size);
      r.m.material.opacity = (1 - u) * (r.column ? 0.5 : 0.9);
    }
    for (let i = 0; i < SPARKS; i++) {
      const s = this.sparks[i];
      if (s.life <= 0) {
        if (this.tint[i * 3] || this.tint[i * 3 + 1] || this.tint[i * 3 + 2]) this.tint.fill(0, i * 3, i * 3 + 3);
        continue;
      }
      s.life -= dt;
      s.v.y -= 11 * dt;
      const k = i * 3;
      this.spot[k] += s.v.x * dt;
      this.spot[k + 1] += s.v.y * dt;
      this.spot[k + 2] += s.v.z * dt;
      if (this.spot[k + 1] < 0.03) {
        this.spot[k + 1] = 0.03;
        s.v.y *= -0.35;
      }
      const f = Math.max(0, s.life / s.max);
      this.tint[k] = s.c.r * f;
      this.tint[k + 1] = s.c.g * f;
      this.tint[k + 2] = s.c.b * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  clear() {
    this.update(10);
  }
}
