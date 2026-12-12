window.addEventListener('load', function () {
  if (typeof AFRAME === 'undefined') return;

  const scene = document.querySelector('a-scene');
  const desktopLight = document.querySelector('#desktop-light');
  const desktopReticle = document.querySelector('#desktop-aim-reticle');

  // VR-ba belépve kikapcsoljuk a laptopos fejfényt, hogy csak a kézi zseblámpa világítson
  scene.addEventListener('enter-vr', () => {
    if (desktopLight) desktopLight.setAttribute('intensity', 0);
    if (desktopReticle) desktopReticle.setAttribute('visible', false);
  });
  scene.addEventListener('exit-vr', () => {
    if (desktopLight) desktopLight.setAttribute('intensity', 2.5);
    if (desktopReticle) desktopReticle.setAttribute('visible', true);
  });

  // Zseblámpa ki/be kapcsolása (Quest ravasz / A gomb + laptopon F gomb)
  AFRAME.registerComponent('flashlight-toggle', {
    init: function () {
      this.isOn = true;
      this.vrLight = document.querySelector('#vr-flashlight');

      const toggle = () => {
        this.isOn = !this.isOn;
        if (this.vrLight) this.vrLight.setAttribute('intensity', this.isOn ? 10.0 : 0);
        if (desktopLight && !scene.is('vr-mode')) {
          desktopLight.setAttribute('intensity', this.isOn ? 8.0 : 0);
        }
      };

      // VR kontroller gombok
      this.el.addEventListener('triggerdown', toggle);
      this.el.addEventListener('abuttondown', () => {
        const candleSystem = scene.components['candle-system'];
        if (!candleSystem || !candleSystem.tryLightNearest(this.el)) toggle();
      });

      // Laptop billentyű
      window.addEventListener('keydown', (e) => {
        if (e.key.toLowerCase() === 'f') toggle();
      });
    },
  });

  // Sétálás a Quest 3S bal analóg karjával
  AFRAME.registerComponent('vr-movement', {
    init: function () {
      this.axis = [0, 0];
      this.head = document.querySelector('#player-head');
      const leftHand = document.querySelector('#left-hand');
      leftHand.addEventListener('thumbstickmoved', (evt) => {
        this.axis = [evt.detail.x, evt.detail.y];
      });
    },
    tick: function (time, timeDelta) {
      if (Math.abs(this.axis[0]) < 0.1 && Math.abs(this.axis[1]) < 0.1) return;
      const dt = timeDelta / 1000;
      const speed = 2.8;

      const direction = new THREE.Vector3();
      this.head.object3D.getWorldDirection(direction);
      direction.y = 0;
      direction.normalize();

      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize();

      this.el.object3D.position.addScaledVector(direction, this.axis[1] * speed * dt);
      this.el.object3D.position.addScaledVector(right, this.axis[0] * speed * dt);
    },
  });

  AFRAME.registerComponent('candle-system', {
    init: function () {
      this.camera = document.querySelector('#player-head');
      this.leftHand = document.querySelector('#left-hand');
      this.candles = Array.from(document.querySelectorAll('.candle'));
      this.onLeftAction = () => this.tryLightNearest(this.leftHand);
      this.leftHand.addEventListener('xbuttondown', this.onLeftAction);
    },
    remove: function () {
      this.leftHand.removeEventListener('xbuttondown', this.onLeftAction);
    },
    tryLightNearest: function (holder) {
      const origin = holder.object3D.getWorldPosition(new THREE.Vector3());
      let nearest = null;
      let nearestDistance = 2.2;

      this.candles.forEach((candle) => {
        if (candle.dataset.lit === 'true') return;
        const position = candle.object3D.getWorldPosition(new THREE.Vector3());
        const distance = origin.distanceTo(position);
        if (distance < nearestDistance) {
          nearest = candle;
          nearestDistance = distance;
        }
      });

      if (!nearest) return false;
      nearest.dataset.lit = 'true';
      nearest.querySelector('.candle-flame').setAttribute('visible', true);
      nearest.querySelector('.candle-glow').setAttribute('intensity', 2.2);
      return true;
    },
  });

  AFRAME.registerComponent('rock-system', {
    init: function () {
      this.stones = [];
      this.heldStone = null;
      this.holder = null;
      this.camera = document.querySelector('#player-head');
      this.rightHand = document.querySelector('#right-hand');
      this.spawnStones(12);

      this.onKeyDown = (event) => {
        if (event.code !== 'KeyE' || event.repeat || scene.is('vr-mode')) return;
        event.preventDefault();
        const candleSystem = scene.components['candle-system'];
        if (candleSystem && candleSystem.tryLightNearest(this.camera)) return;
        if (this.heldStone) this.throwHeldStone();
        else this.pickUpNearest(this.camera, 2.7);
      };
      this.onGrab = () => this.pickUpNearest(this.rightHand, 0.8);
      this.onRelease = () => {
        if (this.holder === this.rightHand) this.throwHeldStone();
      };

      window.addEventListener('keydown', this.onKeyDown);
      this.rightHand.addEventListener('gripdown', this.onGrab);
      this.rightHand.addEventListener('gripup', this.onRelease);
      this.rightHand.addEventListener('pinchstarted', this.onGrab);
      this.rightHand.addEventListener('pinchended', this.onRelease);
    },
    remove: function () {
      window.removeEventListener('keydown', this.onKeyDown);
      this.rightHand.removeEventListener('gripdown', this.onGrab);
      this.rightHand.removeEventListener('gripup', this.onRelease);
      this.rightHand.removeEventListener('pinchstarted', this.onGrab);
      this.rightHand.removeEventListener('pinchended', this.onRelease);
    },
    spawnStones: function (count) {
      const covers = [
        { x: -2, z: -3, halfX: 1.6, halfZ: 0.9 },
        { x: 3, z: -5, halfX: 0.9, halfZ: 1.5 },
        { x: 0, z: -7, halfX: 2.0, halfZ: 0.9 },
      ];
      const colors = ['#716b60', '#817a6e', '#5f625e', '#918777'];

      for (let i = 0; i < count; i++) {
        let position = null;
        for (let attempt = 0; attempt < 100; attempt++) {
          const x = Math.random() * 18 - 9;
          const z = Math.random() * 18 - 9;
          const nearStart = Math.hypot(x, z - 2) < 2.2;
          const nearKiller = Math.hypot(x + 6, z + 8) < 2.2;
          const insideCover = covers.some(
            (cover) => Math.abs(x - cover.x) < cover.halfX + 0.45 && Math.abs(z - cover.z) < cover.halfZ + 0.45,
          );
          const crowded = this.stones.some(
            (stone) => stone.el.object3D.position.distanceTo(new THREE.Vector3(x, 0, z)) < 1.1,
          );
          if (!nearStart && !nearKiller && !insideCover && !crowded) {
            position = new THREE.Vector3(x, 0.17, z);
            break;
          }
        }
        if (!position) continue;

        const element = document.createElement('a-icosahedron');
        element.setAttribute('radius', '0.17');
        element.setAttribute('detail', '1');
        element.setAttribute('color', colors[Math.floor(Math.random() * colors.length)]);
        element.setAttribute('material', 'roughness: 1; metalness: 0');
        element.setAttribute('position', `${position.x} ${position.y} ${position.z}`);
        this.el.appendChild(element);
        this.stones.push({ el: element, velocity: new THREE.Vector3(), flying: false });
      }
    },
    getWorldPosition: function (entity) {
      entity.object3D.updateMatrixWorld(true);
      return entity.object3D.getWorldPosition(new THREE.Vector3());
    },
    pickUpNearest: function (holder, maxDistance) {
      if (this.heldStone) return;
      const origin = this.getWorldPosition(holder);
      let nearestStone = null;
      let nearestDistance = maxDistance;

      this.stones.forEach((stone) => {
        if (stone.flying) return;
        const distance = this.getWorldPosition(stone.el).distanceTo(origin);
        if (distance < nearestDistance) {
          nearestStone = stone;
          nearestDistance = distance;
        }
      });

      if (!nearestStone) return;
      this.heldStone = nearestStone;
      this.holder = holder;
    },
    throwHeldStone: function () {
      if (!this.heldStone || !this.holder) return;
      const stone = this.heldStone;
      const holder = this.holder;
      const direction = new THREE.Vector3(0, 0, -1);
      holder.object3D.updateMatrixWorld(true);
      if (holder === this.camera) {
        holder.object3D.getWorldDirection(direction);
      } else {
        direction.applyQuaternion(holder.object3D.getWorldQuaternion(new THREE.Quaternion())).normalize();
      }

      stone.velocity.copy(direction).multiplyScalar(7);
      stone.velocity.y += 2.4;
      stone.flying = true;
      this.heldStone = null;
      this.holder = null;
    },
    tick: function (time, timeDelta) {
      const dt = Math.min(timeDelta / 1000, 0.05);
      this.stones.forEach((stone) => {
        const object = stone.el.object3D;
        if (stone === this.heldStone && this.holder) {
          this.holder.object3D.updateMatrixWorld(true);
          const offset =
            this.holder === this.camera ? new THREE.Vector3(0.28, -0.22, -0.6) : new THREE.Vector3(0, -0.08, -0.18);
          object.position.copy(this.holder.object3D.localToWorld(offset));
          return;
        }
        if (!stone.flying) return;

        stone.velocity.y -= 9.8 * dt;
        object.position.addScaledVector(stone.velocity, dt);
        if (Math.abs(object.position.x) > 11.3) {
          object.position.x = Math.sign(object.position.x) * 11.3;
          stone.velocity.x *= -0.45;
        }
        if (Math.abs(object.position.z) > 11.3) {
          object.position.z = Math.sign(object.position.z) * 11.3;
          stone.velocity.z *= -0.45;
        }

        if (object.position.y <= 0.17) {
          object.position.y = 0.17;
          stone.velocity.set(0, 0, 0);
          stone.flying = false;
          this.el.emit('rock-landed', { position: object.position.clone() }, false);
        }
      });
    },
  });

  // Guggolás szimulálása laptopon (C gomb)
  AFRAME.registerComponent('crouch-control', {
    init: function () {
      this.isCrouching = false;
      window.addEventListener('keydown', (e) => {
        if (e.key.toLowerCase() === 'c') {
          this.isCrouching = !this.isCrouching;
          const pos = this.el.getAttribute('position');
          this.el.setAttribute('position', { x: pos.x, y: this.isCrouching ? 0.75 : 1.6, z: pos.z });
        }
      });
    },
  });

  AFRAME.registerComponent('weapon-system', {
    init: function () {
      this.camera = document.querySelector('#player-head');
      this.killer = document.querySelector('#killer');
      this.weaponAim = document.querySelector('#weapon-aim');
      this.muzzle = document.querySelector('#weapon-muzzle-flash');
      this.audioContext = null;
      this.cooldown = false;

      this.onTrigger = () => this.fire(this.weaponAim);
      this.onDesktopFire = (event) => {
        if (!scene.is('vr-mode') && event.button === 0) this.fire(this.camera);
      };
      this.onKeyDown = (event) => {
        if (event.code === 'Space' && !event.repeat && !scene.is('vr-mode')) {
          event.preventDefault();
          this.fire(this.camera);
        }
      };

      this.el.addEventListener('triggerdown', this.onTrigger);
      this.el.addEventListener('pinchstarted', this.onTrigger);
      document.addEventListener('mousedown', this.onDesktopFire, true);
      window.addEventListener('keydown', this.onKeyDown);
    },
    remove: function () {
      this.el.removeEventListener('triggerdown', this.onTrigger);
      this.el.removeEventListener('pinchstarted', this.onTrigger);
      document.removeEventListener('mousedown', this.onDesktopFire, true);
      window.removeEventListener('keydown', this.onKeyDown);
    },
    fire: function (source) {
      if (this.cooldown || !source || !this.killer) return;
      this.cooldown = true;
      this.playShot();
      window.setTimeout(() => {
        this.cooldown = false;
      }, 300);
      if (this.muzzle) {
        this.muzzle.setAttribute('intensity', 2.5);
        window.setTimeout(() => this.muzzle.setAttribute('intensity', 0), 65);
      }

      const desktopCamera = source === this.camera ? this.camera.getObject3D('camera') || this.camera.object3D : null;
      const aimObject = desktopCamera || source.object3D;
      aimObject.updateMatrixWorld(true);
      const origin = desktopCamera
        ? desktopCamera.getWorldPosition(new THREE.Vector3())
        : this.muzzle.object3D.getWorldPosition(new THREE.Vector3());
      const direction = new THREE.Vector3();
      aimObject.getWorldDirection(direction);

      const raycaster = new THREE.Raycaster(origin, direction, 0, 40);
      const enemyHits = raycaster.intersectObject(this.killer.object3D, true);
      const covers = Array.from(document.querySelectorAll('.cover')).map((element) => element.object3D);
      const coverHits = raycaster.intersectObjects(covers, true);
      const enemyHit = enemyHits[0];
      const coverHit = coverHits[0];
      const canHitEnemy = enemyHit && (!coverHit || enemyHit.distance < coverHit.distance);
      const impactPoint = canHitEnemy
        ? enemyHit.point
        : coverHit
          ? coverHit.point
          : origin.clone().addScaledVector(direction, 30);

      const tracer = document.createElement('a-entity');
      tracer.setAttribute('line', {
        start: `${origin.x} ${origin.y} ${origin.z}`,
        end: `${impactPoint.x} ${impactPoint.y} ${impactPoint.z}`,
        color: '#ffb347',
        opacity: 0.9,
      });
      this.el.sceneEl.appendChild(tracer);
      window.setTimeout(() => tracer.remove(), 100);

      if (canHitEnemy) {
        const enemyAI = this.killer.components['killer-ai'];
        if (enemyAI) enemyAI.takeHit();
      }
    },
    playShot: function () {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!this.audioContext) this.audioContext = new AudioContext();

      const context = this.audioContext;
      if (context.state === 'suspended') context.resume().catch(() => {});

      const now = context.currentTime;
      const noiseLength = Math.floor(context.sampleRate * 0.055);
      const noiseBuffer = context.createBuffer(1, noiseLength, context.sampleRate);
      const noiseData = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseLength; i++) noiseData[i] = (Math.random() * 2 - 1) * (1 - i / noiseLength);

      const noise = context.createBufferSource();
      noise.buffer = noiseBuffer;
      const noiseFilter = context.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.setValueAtTime(1800, now);
      const noiseGain = context.createGain();
      noiseGain.gain.setValueAtTime(0.3, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      noise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(context.destination);
      noise.start(now);
      noise.stop(now + 0.06);

      const thump = context.createOscillator();
      thump.type = 'sawtooth';
      thump.frequency.setValueAtTime(125, now);
      thump.frequency.exponentialRampToValueAtTime(38, now + 0.14);
      const thumpGain = context.createGain();
      thumpGain.gain.setValueAtTime(0.45, now);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      thump.connect(thumpGain);
      thumpGain.connect(context.destination);
      thump.start(now);
      thump.stop(now + 0.15);
    },
  });

  // Gyilkos mesterséges intelligencia
  AFRAME.registerComponent('killer-ai', {
    init: function () {
      this.waypoints = [
        new THREE.Vector3(-6, 0, -8),
        new THREE.Vector3(6, 0, -8),
        new THREE.Vector3(6, 0, 2),
        new THREE.Vector3(-6, 0, 2),
      ];
      this.currentTarget = 0;
      this.raycaster = new THREE.Raycaster();
      this.head = document.querySelector('#player-head');
      this.chasing = false;
      this.alive = true;
      this.spawnPosition = new THREE.Vector3(-6, 0, -8);
      this.investigationTarget = null;
      this.investigationTime = 0;
      this.onRockLanded = (event) => {
        const position = event.detail.position;
        this.investigationTarget = new THREE.Vector3(position.x, 0, position.z);
        this.investigationTime = 7;
      };
      this.el.sceneEl.addEventListener('rock-landed', this.onRockLanded);
    },
    remove: function () {
      this.el.sceneEl.removeEventListener('rock-landed', this.onRockLanded);
      if (this.respawnTimer) window.clearTimeout(this.respawnTimer);
    },
    takeHit: function () {
      if (!this.alive) return;
      this.alive = false;
      this.investigationTarget = null;
      this.investigationTime = 0;
      this.el.setAttribute('visible', false);
      this.respawnTimer = window.setTimeout(() => {
        this.el.object3D.position.copy(this.spawnPosition);
        this.el.object3D.rotation.set(0, 0, 0);
        this.currentTarget = 0;
        this.chasing = false;
        this.alive = true;
        this.el.setAttribute('visible', true);
        this.respawnTimer = null;
      }, 3000);
    },
    tick: function (time, timeDelta) {
      if (!this.head || !this.alive) return;
      const dt = timeDelta / 1000;
      this.investigationTime = Math.max(0, this.investigationTime - dt);
      if (this.investigationTime === 0) this.investigationTarget = null;
      const killerPos = this.el.object3D.position;
      const headWorldPos = new THREE.Vector3();
      this.head.object3D.getWorldPosition(headWorldPos);

      const eyePos = new THREE.Vector3(killerPos.x, 2.1, killerPos.z);
      const dir = new THREE.Vector3().subVectors(headWorldPos, eyePos);
      const distToPlayer = dir.length();
      dir.normalize();

      this.raycaster.set(eyePos, dir);
      const covers = Array.from(document.querySelectorAll('.cover')).map((el) => el.object3D);
      const intersects = this.raycaster.intersectObjects(covers, true);
      const playerVisible = distToPlayer < 10 && (intersects.length === 0 || intersects[0].distance > distToPlayer);
      const investigating = this.investigationTime > 0 && this.investigationTarget !== null;
      this.chasing = !investigating && playerVisible;

      const targetPos = investigating
        ? this.investigationTarget
        : this.chasing
          ? new THREE.Vector3(headWorldPos.x, 0, headWorldPos.z)
          : this.waypoints[this.currentTarget];

      const moveDir = new THREE.Vector3().subVectors(targetPos, killerPos);
      const dist = moveDir.length();

      if (!this.chasing && !investigating && dist < 0.4) {
        this.currentTarget = (this.currentTarget + 1) % this.waypoints.length;
      } else if (dist > 0.05) {
        moveDir.normalize();
        const speed = this.chasing ? 0.7 : 0.4;
        killerPos.addScaledVector(moveDir, speed * dt);
        this.el.object3D.lookAt(targetPos.x, 0, targetPos.z);
      }

      if (distToPlayer < 1.1) {
        alert('Elkapott a gyilkos! Próbáld újra!');
        location.reload();
      }
    },
  });

  const killer = document.querySelector('#killer');
  if (killer) killer.setAttribute('killer-ai', '');
  const leftHand = document.querySelector('#left-hand');
  if (leftHand) leftHand.setAttribute('weapon-system', '');
  scene.setAttribute('candle-system', '');
  scene.setAttribute('rock-system', '');
});
