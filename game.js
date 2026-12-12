window.addEventListener('load', function () {
  if (typeof AFRAME === 'undefined') return;

  const scene = document.querySelector('a-scene');
  const desktopLight = document.querySelector('#desktop-light');
  const desktopReticle = document.querySelector('#desktop-aim-reticle');
  let flashlightIsOn = true;

  // VR-ba belépve kikapcsoljuk a laptopos fejfényt, hogy csak a kézi zseblámpa világítson
  scene.addEventListener('enter-vr', () => {
    if (desktopLight) desktopLight.setAttribute('intensity', 0);
    if (desktopReticle) desktopReticle.setAttribute('visible', false);
  });
  scene.addEventListener('exit-vr', () => {
    if (desktopLight) desktopLight.setAttribute('intensity', flashlightIsOn ? 16.0 : 0);
    if (desktopReticle) desktopReticle.setAttribute('visible', true);
  });

  // Zseblámpa ki/be kapcsolása (Quest ravasz / A gomb + laptopon F gomb)
  AFRAME.registerComponent('flashlight-toggle', {
    init: function () {
      this.isOn = true;
      this.vrLight = document.querySelector('#vr-flashlight');

      const toggle = () => {
        this.isOn = !this.isOn;
        flashlightIsOn = this.isOn;
        if (this.vrLight) this.vrLight.setAttribute('intensity', this.isOn ? 18.0 : 0);
        if (desktopLight && !scene.is('vr-mode')) {
          desktopLight.setAttribute('intensity', this.isOn ? 16.0 : 0);
        }
      };

      // VR kontroller gombok
      this.el.addEventListener('triggerdown', toggle);
      this.el.addEventListener('abuttondown', () => {
        const dungeon = scene.components['dungeon-system'];
        if (dungeon && dungeon.tryOpenNearest(this.el)) return;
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
      this.keys = new Set();
      this.head = document.querySelector('#player-head');
      const leftHand = document.querySelector('#left-hand');
      leftHand.addEventListener('thumbstickmoved', (evt) => {
        this.axis = [evt.detail.x, evt.detail.y];
      });
      this.onKeyDown = (event) => {
        const key = event.key.toLowerCase();
        if (!['w', 'a', 's', 'd'].includes(key)) return;
        this.keys.add(key);
        event.preventDefault();
      };
      this.onKeyUp = (event) => this.keys.delete(event.key.toLowerCase());
      this.onBlur = () => this.keys.clear();
      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
      window.addEventListener('blur', this.onBlur);
    },
    remove: function () {
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onBlur);
    },
    tick: function (time, timeDelta) {
      let horizontal = this.axis[0] + (this.keys.has('a') ? 1 : 0) - (this.keys.has('d') ? 1 : 0);
      let forward = this.axis[1] + (this.keys.has('w') ? 1 : 0) - (this.keys.has('s') ? 1 : 0);
      if (Math.abs(horizontal) < 0.1 && Math.abs(forward) < 0.1) return;
      const inputLength = Math.hypot(horizontal, forward);
      if (inputLength > 1) {
        horizontal /= inputLength;
        forward /= inputLength;
      }
      const dt = Math.min(timeDelta / 1000, 0.05);
      const speed = 2.8;

      const direction = new THREE.Vector3();
      this.head.object3D.getWorldDirection(direction);
      direction.y = 0;
      direction.normalize();

      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize();
      const deltaX = (direction.x * forward + right.x * horizontal) * speed * dt;
      const deltaZ = (direction.z * forward + right.z * horizontal) * speed * dt;
      const world = this.el.sceneEl.components['dungeon-system'];
      if (!world) return;
      world.movePlayer(this.el.object3D.position, deltaX, deltaZ, 0.45);
    },
  });

  AFRAME.registerComponent('candle-system', {
    init: function () {
      this.camera = document.querySelector('#player-head');
      this.leftHand = document.querySelector('#left-hand');
      this.onLeftAction = () => {
        const dungeon = scene.components['dungeon-system'];
        if (!dungeon || !dungeon.tryOpenNearest(this.leftHand)) this.tryLightNearest(this.leftHand);
      };
      this.leftHand.addEventListener('xbuttondown', this.onLeftAction);
    },
    remove: function () {
      this.leftHand.removeEventListener('xbuttondown', this.onLeftAction);
    },
    tryLightNearest: function (holder) {
      holder.object3D.updateMatrixWorld(true);
      const origin = holder.object3D.getWorldPosition(new THREE.Vector3());
      let nearest = null;
      let nearestDistance = 2.2;

      Array.from(document.querySelectorAll('.candle')).forEach((candle) => {
        if (candle.dataset.lit === 'true') return;
        candle.object3D.updateMatrixWorld(true);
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
      this.onRoomCreated = (event) => this.spawnStone(event.detail.room);
      this.el.addEventListener('dungeon-room-created', this.onRoomCreated);
      const dungeon = scene.components['dungeon-system'];
      if (dungeon && dungeon.currentRoom) this.spawnStone(dungeon.currentRoom);

      this.onKeyDown = (event) => {
        if (event.code !== 'KeyE' || event.repeat || scene.is('vr-mode')) return;
        event.preventDefault();
        const dungeon = scene.components['dungeon-system'];
        if (dungeon && dungeon.tryOpenNearest(this.camera)) return;
        const candleSystem = scene.components['candle-system'];
        if (candleSystem && candleSystem.tryLightNearest(this.camera)) return;
        if (this.heldStone) this.throwHeldStone();
        else this.pickUpNearest(this.camera, 2.7);
      };
      this.onGrab = () => {
        const dungeon = scene.components['dungeon-system'];
        if (!dungeon || !dungeon.tryOpenNearest(this.rightHand)) this.pickUpNearest(this.rightHand, 0.8);
      };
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
      this.el.removeEventListener('dungeon-room-created', this.onRoomCreated);
      this.rightHand.removeEventListener('gripdown', this.onGrab);
      this.rightHand.removeEventListener('gripup', this.onRelease);
      this.rightHand.removeEventListener('pinchstarted', this.onGrab);
      this.rightHand.removeEventListener('pinchended', this.onRelease);
    },
    spawnStone: function (room) {
      const dungeon = scene.components['dungeon-system'];
      if (!dungeon || !room) return;
      const colors = ['#716b60', '#817a6e', '#5f625e', '#918777'];
      const spot = dungeon.randomSpot(room, [], 0.7);
      const position = new THREE.Vector3(spot.x, 0.17, spot.z);
      const element = document.createElement('a-icosahedron');
      element.setAttribute('radius', '0.17');
      element.setAttribute('detail', '1');
      element.setAttribute('color', colors[Math.floor(Math.random() * colors.length)]);
      element.setAttribute('material', 'roughness: 1; metalness: 0');
      element.setAttribute('position', `${position.x} ${position.y} ${position.z}`);
      this.el.appendChild(element);
      this.stones.push({ el: element, position, roomId: room.id, velocity: new THREE.Vector3(), flying: false });
    },
    keepRoomStones: function (roomId) {
      this.stones = this.stones.filter((stone) => {
        if (stone.roomId === roomId) return true;
        stone.el.remove();
        if (this.heldStone === stone) {
          this.heldStone = null;
          this.holder = null;
        }
        return false;
      });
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
      if (this.cooldown || !source) return;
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
      if (!desktopCamera) direction.negate();

      const raycaster = new THREE.Raycaster(origin, direction, 0, 40);
      const enemies = Array.from(document.querySelectorAll('.enemy'));
      const enemyHits = raycaster.intersectObjects(
        enemies.map((enemy) => enemy.object3D),
        true,
      );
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
        let enemyElement = enemyHit.object.el;
        while (enemyElement && !enemyElement.classList.contains('enemy')) enemyElement = enemyElement.parentElement;
        const enemyAI = enemyElement && enemyElement.components['killer-ai'];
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
      const room = this.el.closest('.generated-room');
      const minX = Number(room.dataset.minX);
      const maxX = Number(room.dataset.maxX);
      const minZ = Number(room.dataset.minZ);
      const maxZ = Number(room.dataset.maxZ);
      this.waypoints = [
        new THREE.Vector3(minX, 0, minZ),
        new THREE.Vector3(maxX, 0, minZ),
        new THREE.Vector3(maxX, 0, maxZ),
        new THREE.Vector3(minX, 0, maxZ),
      ];
      this.currentTarget = 0;
      this.raycaster = new THREE.Raycaster();
      this.head = document.querySelector('#player-head');
      this.chasing = false;
      this.alive = true;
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
    },
    takeHit: function () {
      if (!this.alive) return;
      this.alive = false;
      this.investigationTarget = null;
      this.investigationTime = 0;
      this.el.remove();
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
        const dungeon = this.el.sceneEl.components['dungeon-system'];
        if (dungeon) dungeon.movePlayer(killerPos, moveDir.x * speed * dt, moveDir.z * speed * dt, 0.4);
        else killerPos.addScaledVector(moveDir, speed * dt);
        this.el.object3D.lookAt(targetPos.x, 0, targetPos.z);
      }

      if (distToPlayer < 1.1) {
        alert('Elkapott a gyilkos! Próbáld újra!');
        location.reload();
      }
    },
  });

  AFRAME.registerComponent('dungeon-system', {
    init: function () {
      this.root = document.querySelector('#generated-world');
      this.rooms = [];
      this.doors = [];
      this.corridors = [];
      this.colliders = [];
      this.pendingTransition = null;
      this.roomId = 0;
      this.doorWidth = 2.4;
      this.corridorLength = 6;
      this.currentRoom = this.createRoom(0, this.randomInt(16, 22), this.randomInt(16, 22), ['north']);
    },
    randomInt: function (min, max) {
      return Math.floor(Math.random() * (max - min + 1)) + min;
    },
    addCollider: function (x, z, width, depth) {
      const collider = {
        minX: x - width / 2,
        maxX: x + width / 2,
        minZ: z - depth / 2,
        maxZ: z + depth / 2,
      };
      this.colliders.push(collider);
      return collider;
    },
    addBox: function (parent, x, y, z, width, height, depth, color, solid = true) {
      const box = document.createElement('a-box');
      box.classList.add('cover');
      box.setAttribute('position', `${x} ${y} ${z}`);
      box.setAttribute('width', width);
      box.setAttribute('height', height);
      box.setAttribute('depth', depth);
      box.setAttribute('color', color);
      parent.appendChild(box);
      if (solid) box.dataset.collider = String(this.addCollider(x, z, width, depth));
      return box;
    },
    isBlocked: function (x, z, radius) {
      return this.colliders.some((collider) => {
        const nearestX = Math.max(collider.minX, Math.min(x, collider.maxX));
        const nearestZ = Math.max(collider.minZ, Math.min(z, collider.maxZ));
        return (x - nearestX) ** 2 + (z - nearestZ) ** 2 < radius ** 2;
      });
    },
    movePlayer: function (position, deltaX, deltaZ, radius) {
      const stepCount = Math.max(1, Math.ceil(Math.hypot(deltaX, deltaZ) / 0.1));
      const stepX = deltaX / stepCount;
      const stepZ = deltaZ / stepCount;
      for (let step = 0; step < stepCount; step++) {
        let moved = false;
        const nextX = position.x + stepX;
        if (!this.isBlocked(nextX, position.z, radius)) {
          position.x = nextX;
          moved = true;
        }
        const nextZ = position.z + stepZ;
        if (!this.isBlocked(position.x, nextZ, radius)) {
          position.z = nextZ;
          moved = true;
        }
        if (!moved) break;
      }
    },
    cleanupPreviousRooms: function (transition) {
      const retainedCorridor = transition.corridor;
      this.closeDoor(transition.sourceDoor);
      retainedCorridor.el.appendChild(transition.sourceDoor.pivot);
      transition.sourceDoor.connectedRoom = null;
      transition.sourceDoor.corridor = retainedCorridor;
      this.rooms.forEach((room) => {
        if (room !== transition.room) room.el.remove();
      });
      this.corridors.forEach((corridor) => {
        if (corridor !== retainedCorridor) corridor.el.remove();
      });

      const currentDoors = Object.values(transition.room.doors);
      currentDoors.forEach((door) => {
        door.connectedRoom = null;
        door.corridor = null;
      });
      transition.room.connections = {};
      this.rooms = [transition.room];
      this.corridors = [retainedCorridor];
      this.doors = currentDoors;
      const openDoorColliders = new Set(currentDoors.filter((door) => door.open).map((door) => door.collider));
      this.colliders = [
        ...transition.room.colliders.filter((collider) => !openDoorColliders.has(collider)),
        ...retainedCorridor.colliders,
        transition.sourceDoor.collider,
      ];
      this.currentRoom = transition.room;
      this.pendingTransition = null;

      const rockSystem = this.el.components['rock-system'];
      if (rockSystem) rockSystem.keepRoomStones(transition.room.id);
    },
    closeDoor: function (door) {
      if (!door || !door.open) return;
      door.open = false;
      if (!this.colliders.includes(door.collider)) this.colliders.push(door.collider);
      door.pivot.removeAttribute('animation__open');
      door.pivot.setAttribute('animation__close', {
        property: 'rotation',
        to: '0 0 0',
        dur: 400,
        easing: 'easeInCubic',
      });
    },
    createRoom: function (centerZ, width, depth, doorSides = ['south', 'north']) {
      const colliderStart = this.colliders.length;
      const roomElement = document.createElement('a-entity');
      roomElement.classList.add('generated-room');
      roomElement.dataset.roomId = String(++this.roomId);
      roomElement.dataset.minX = String(-width / 2 + 1.5);
      roomElement.dataset.maxX = String(width / 2 - 1.5);
      roomElement.dataset.minZ = String(centerZ - depth / 2 + 1.5);
      roomElement.dataset.maxZ = String(centerZ + depth / 2 - 1.5);
      this.root.appendChild(roomElement);

      const room = {
        id: this.roomId,
        el: roomElement,
        centerZ,
        width,
        depth,
        doors: {},
        connections: {},
      };
      const floor = document.createElement('a-plane');
      floor.setAttribute('position', `0 0 ${centerZ}`);
      floor.setAttribute('rotation', '-90 0 0');
      floor.setAttribute('width', width);
      floor.setAttribute('height', depth);
      floor.setAttribute('color', '#222222');
      roomElement.appendChild(floor);

      const wallThickness = 0.3;
      const wallHeight = 4;
      this.addBox(roomElement, -width / 2, wallHeight / 2, centerZ, wallThickness, wallHeight, depth, '#181818');
      this.addBox(roomElement, width / 2, wallHeight / 2, centerZ, wallThickness, wallHeight, depth, '#181818');

      ['south', 'north'].forEach((side) => {
        const wallZ = centerZ + (side === 'north' ? depth / 2 : -depth / 2);
        if (!doorSides.includes(side)) {
          this.addBox(roomElement, 0, wallHeight / 2, wallZ, width, wallHeight, wallThickness, '#181818');
          return;
        }
        const segmentWidth = (width - this.doorWidth) / 2;
        const segmentCenter = this.doorWidth / 2 + segmentWidth / 2;
        this.addBox(
          roomElement,
          -segmentCenter,
          wallHeight / 2,
          wallZ,
          segmentWidth,
          wallHeight,
          wallThickness,
          '#181818',
        );
        this.addBox(
          roomElement,
          segmentCenter,
          wallHeight / 2,
          wallZ,
          segmentWidth,
          wallHeight,
          wallThickness,
          '#181818',
        );
        this.addBox(roomElement, 0, 3.5, wallZ, this.doorWidth, 1, wallThickness, '#181818', false);
        room.doors[side] = this.createDoor(room, side, wallZ);
      });

      this.spawnRoomContents(room);
      if (room.id > 1) this.spawnEnemy(room);
      room.colliders = this.colliders.slice(colliderStart);
      this.rooms.push(room);
      this.el.emit('dungeon-room-created', { room }, false);
      return room;
    },
    createDoor: function (room, side, wallZ) {
      const pivot = document.createElement('a-entity');
      pivot.setAttribute('position', `${-this.doorWidth / 2} 0 ${wallZ}`);
      const leaf = document.createElement('a-box');
      leaf.classList.add('cover');
      leaf.setAttribute('position', `${this.doorWidth / 2} 1.4 0`);
      leaf.setAttribute('width', this.doorWidth);
      leaf.setAttribute('height', '2.8');
      leaf.setAttribute('depth', '0.16');
      leaf.setAttribute('color', '#39271b');
      pivot.appendChild(leaf);
      room.el.appendChild(pivot);

      const door = {
        room,
        side,
        pivot,
        center: new THREE.Vector3(0, 1.3, wallZ),
        collider: this.addCollider(0, wallZ, this.doorWidth, 0.3),
        open: false,
        connectedRoom: null,
      };
      this.doors.push(door);
      return door;
    },
    createCorridor: function (startZ, endZ) {
      const colliderStart = this.colliders.length;
      const corridor = document.createElement('a-entity');
      corridor.classList.add('generated-corridor');
      this.root.appendChild(corridor);
      const width = 4;
      const length = Math.abs(endZ - startZ);
      const centerZ = (startZ + endZ) / 2;
      const floor = document.createElement('a-plane');
      floor.setAttribute('position', `0 0 ${centerZ}`);
      floor.setAttribute('rotation', '-90 0 0');
      floor.setAttribute('width', width);
      floor.setAttribute('height', length);
      floor.setAttribute('color', '#191919');
      corridor.appendChild(floor);
      this.addBox(corridor, -width / 2, 2, centerZ, 0.3, 4, length, '#181818');
      this.addBox(corridor, width / 2, 2, centerZ, 0.3, 4, length, '#181818');
      const generatedCorridor = { el: corridor, colliders: this.colliders.slice(colliderStart) };
      this.corridors.push(generatedCorridor);
      return generatedCorridor;
    },
    connectDoor: function (door) {
      if (door.connectedRoom) return;
      const direction = door.side === 'north' ? 1 : -1;
      const edgeZ = door.room.centerZ + (direction * door.room.depth) / 2;
      const nextEdgeZ = edgeZ + direction * this.corridorLength;
      const nextWidth = this.randomInt(16, 22);
      const nextDepth = this.randomInt(16, 22);
      const nextCenterZ = nextEdgeZ + (direction * nextDepth) / 2;
      const corridor = this.createCorridor(edgeZ, nextEdgeZ);
      const nextRoom = this.createRoom(nextCenterZ, nextWidth, nextDepth);
      const oppositeSide = door.side === 'north' ? 'south' : 'north';
      const entryDoor = nextRoom.doors[oppositeSide];
      door.connectedRoom = nextRoom;
      door.corridor = corridor;
      entryDoor.connectedRoom = door.room;
      entryDoor.corridor = corridor;
      door.room.connections[door.side] = nextRoom;
      nextRoom.connections[oppositeSide] = door.room;
      this.pendingTransition = {
        room: nextRoom,
        entryDoor,
        sourceDoor: door,
        corridor,
      };
    },
    openDoor: function (door) {
      door.open = true;
      const colliderIndex = this.colliders.indexOf(door.collider);
      if (colliderIndex !== -1) this.colliders.splice(colliderIndex, 1);
      const angle = door.side === 'north' ? -90 : 90;
      door.pivot.setAttribute('animation__open', {
        property: 'rotation',
        to: `0 ${angle} 0`,
        dur: 700,
        easing: 'easeOutCubic',
      });
      this.connectDoor(door);
      const transition = this.pendingTransition;
      if (transition && transition.entryDoor === door) this.cleanupPreviousRooms(transition);
    },
    tryOpenNearest: function (holder) {
      holder.object3D.updateMatrixWorld(true);
      const origin = holder.object3D.getWorldPosition(new THREE.Vector3());
      let nearest = null;
      let nearestDistance = 2.5;
      this.doors.forEach((door) => {
        if (door.open) return;
        const distance = origin.distanceTo(door.center);
        if (distance < nearestDistance) {
          nearest = door;
          nearestDistance = distance;
        }
      });
      if (!nearest) return false;
      this.openDoor(nearest);
      return true;
    },
    randomSpot: function (room, occupied, clearance) {
      for (let attempt = 0; attempt < 80; attempt++) {
        const x = (Math.random() - 0.5) * (room.width - 4);
        const z = room.centerZ + (Math.random() - 0.5) * (room.depth - 4);
        const nearDoor = Math.abs(x) < 2 && Math.abs(Math.abs(z - room.centerZ) - room.depth / 2) < 2.5;
        const nearStart = room.id === 1 && Math.hypot(x, z - 2) < 3;
        const crowded = occupied.some((item) => Math.hypot(x - item.x, z - item.z) < clearance + item.radius);
        if (!nearDoor && !nearStart && !crowded && !this.isBlocked(x, z, clearance)) return { x, z };
      }
      return { x: 0, z: room.centerZ };
    },
    spawnRoomContents: function (room) {
      const occupied = [];
      const boxCount = this.randomInt(4, 8);
      const boxColors = ['#4a321f', '#3b2718', '#3d3d3d', '#514a40'];
      for (let i = 0; i < boxCount; i++) {
        const width = 0.8 + Math.random() * 1.1;
        const depth = 0.8 + Math.random() * 1.1;
        const height = 0.7 + Math.random() * 1.4;
        const spot = this.randomSpot(room, occupied, 1.2);
        this.addBox(
          room.el,
          spot.x,
          height / 2,
          spot.z,
          width,
          height,
          depth,
          boxColors[this.randomInt(0, boxColors.length - 1)],
        );
        occupied.push({ x: spot.x, z: spot.z, radius: Math.max(width, depth) / 2 });
      }

      const candleCount = this.randomInt(3, 6);
      for (let i = 0; i < candleCount; i++) {
        const spot = this.randomSpot(room, occupied, 0.8);
        this.createCandle(room.el, spot.x, spot.z);
        occupied.push({ x: spot.x, z: spot.z, radius: 0.35 });
      }
    },
    createCandle: function (parent, x, z) {
      const candle = document.createElement('a-entity');
      candle.classList.add('candle');
      candle.setAttribute('position', `${x} 0 ${z}`);
      candle.innerHTML = `
    <a-cylinder position="0 0.28 0" radius="0.1" height="0.56" color="#c9bea3"></a-cylinder>
    <a-cylinder position="0 0.58 0" radius="0.012" height="0.08" color="#282521"></a-cylinder>
    <a-sphere class="candle-flame" position="0 0.68 0" radius="0.07" color="#ff941f"
      material="emissive: #ff7b00; emissiveIntensity: 2" visible="false"></a-sphere>
    <a-light class="candle-glow" type="point" color="#ff9b42" intensity="0" distance="8"
      position="0 0.72 0"></a-light>`;
      parent.appendChild(candle);
    },
    spawnEnemy: function (room) {
      const spot = this.randomSpot(room, [], 2);
      const enemy = document.createElement('a-entity');
      enemy.classList.add('enemy');
      enemy.setAttribute('position', `${spot.x} 0 ${spot.z}`);
      enemy.innerHTML = `
    <a-cylinder position="0 1 0" radius="0.35" height="2" color="#111111"></a-cylinder>
    <a-sphere position="0 2.15 0" radius="0.25" color="#1a1a1a"></a-sphere>
    <a-sphere position="-0.08 2.2 0.22" radius="0.03" color="#ff0000"
      material="emissive: #ff0000; emissiveIntensity: 3"></a-sphere>
    <a-sphere position="0.08 2.2 0.22" radius="0.03" color="#ff0000"
      material="emissive: #ff0000; emissiveIntensity: 3"></a-sphere>
    <a-light type="point" color="#ff0000" intensity="1.5" distance="7" position="0 1.8 0.3"></a-light>`;
      room.el.appendChild(enemy);
      enemy.setAttribute('killer-ai', '');
    },
  });

  scene.setAttribute('dungeon-system', '');
  const leftHand = document.querySelector('#left-hand');
  if (leftHand) leftHand.setAttribute('weapon-system', '');
  scene.setAttribute('candle-system', '');
  scene.setAttribute('rock-system', '');
});
