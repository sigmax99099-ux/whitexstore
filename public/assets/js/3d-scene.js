/**
 * White X Store — Ultra-Light GPU-Accelerated Three.js 3D Motion Background
 * Engineered for 60–120fps lag-free scrolling and zero compositor stutter:
 *  - Single unified WebGL canvas capped at 1.25 DPR
 *  - Pure GPU matrix rotations on geometric cores + orbital rings
 *  - Low-overhead undulating wireframe horizon & soft particle constellation
 *  - Automatic scroll-cooldown & tab-visibility pause + reduced-motion support
 */

(function init3DBackground() {
  let renderer = null;
  let scene = null;
  let camera = null;
  let animFrameId = null;

  function isAdminPage() {
    return (
      window.location.pathname.includes('admin') ||
      window.location.pathname.includes('/white') ||
      document.body.id === 'admin-body' ||
      Boolean(document.getElementById('admin-orders-tbody'))
    );
  }

  function isLightTheme() {
    return (
      document.documentElement.getAttribute('data-theme') === 'light' ||
      document.body.getAttribute('data-theme') === 'light'
    );
  }

  function getPalette() {
    if (isLightTheme()) {
      return {
        bgHex: 0xf1f5fb,
        fogHex: 0xf1f5fb,
        waveColor: 0x7c3aed,
        waveOpacity: 0.11,
        corePrimary: 0xe11d48,
        coreSecondary: 0x0284c7,
        ringColor: 0x7c3aed,
        particleColors: [0xe11d48, 0x7c3aed, 0x0284c7],
        particleOpacity: 0.45
      };
    }
    return {
      bgHex: 0x04060d,
      fogHex: 0x04060d,
      waveColor: 0x8b5cf6,
      waveOpacity: 0.14,
      corePrimary: 0xf43f5e,
      coreSecondary: 0x22d3ee,
      ringColor: 0xa855f7,
      particleColors: [0xf43f5e, 0x8b5cf6, 0x22d3ee],
      particleOpacity: 0.72
    };
  }

  function ensureVantaContainer() {
    let container = document.getElementById('vanta-3d-bg');
    if (!container) {
      container = document.createElement('div');
      container.id = 'vanta-3d-bg';
      container.setAttribute('aria-hidden', 'true');
      document.body.prepend(container);
    }
    return container;
  }

  function createSoftDotTexture() {
    const size = 32;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.4, 'rgba(255, 255, 255, 0.7)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new window.THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function startThreeScene() {
    if (isAdminPage()) return true;
    if (typeof window.THREE === 'undefined') return false;

    const container = ensureVantaContainer();
    container.innerHTML = '';

    const THREE = window.THREE;
    const palette = getPalette();
    const isMobile = window.innerWidth <= 768;
    const prefersReducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    try {
      scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(palette.fogHex, 0.022);

      camera = new THREE.PerspectiveCamera(
        56,
        window.innerWidth / Math.max(1, window.innerHeight),
        0.1,
        150
      );
      camera.position.set(0, 4.0, 26);

      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: false,
        powerPreference: 'high-performance'
      });
      // Cap DPR at 1.25 for silky 60fps+ on 4K/Retina screens
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setClearColor(palette.bgHex, 0);

      const canvas = renderer.domElement;
      canvas.style.cssText =
        'position:fixed; inset:0; width:100vw; height:100vh; z-index:-1; pointer-events:none; display:block; transform:translateZ(0);';
      container.appendChild(canvas);

      // 1. Lightweight 3D Wireframe Horizon Wave
      const segsX = isMobile ? 16 : 28;
      const segsY = isMobile ? 10 : 18;
      const waveGeo = new THREE.PlaneGeometry(84, 50, segsX, segsY);
      waveGeo.rotateX(-Math.PI / 2.25);

      const wavePosAttr = waveGeo.attributes.position;
      const baseWavePositions = new Float32Array(wavePosAttr.array.length);
      baseWavePositions.set(wavePosAttr.array);

      const waveMat = new THREE.MeshBasicMaterial({
        color: palette.waveColor,
        wireframe: true,
        transparent: true,
        opacity: palette.waveOpacity
      });
      const waveMesh = new THREE.Mesh(waveGeo, waveMat);
      waveMesh.position.set(0, -7.2, -6);
      scene.add(waveMesh);

      // 2. Floating Geometric Cores & Orbital Ring (pure GPU matrix rotation)
      const coreGroup = new THREE.Group();
      scene.add(coreGroup);

      const icoGeo = new THREE.IcosahedronGeometry(3.4, 1);
      const icoMat = new THREE.MeshBasicMaterial({
        color: palette.corePrimary,
        wireframe: true,
        transparent: true,
        opacity: 0.22
      });
      const mainCore = new THREE.Mesh(icoGeo, icoMat);
      mainCore.position.set(isMobile ? 4.5 : 10.5, 2.2, -4);
      coreGroup.add(mainCore);

      const innerOctaGeo = new THREE.OctahedronGeometry(1.75, 0);
      const innerOctaMat = new THREE.MeshBasicMaterial({
        color: palette.coreSecondary,
        wireframe: true,
        transparent: true,
        opacity: 0.3
      });
      const innerCore = new THREE.Mesh(innerOctaGeo, innerOctaMat);
      innerCore.position.copy(mainCore.position);
      coreGroup.add(innerCore);

      const torusGeo = new THREE.TorusGeometry(5.1, 0.03, 10, 56);
      const torusMat = new THREE.MeshBasicMaterial({
        color: palette.ringColor,
        transparent: true,
        opacity: 0.26
      });
      const orbitalRing = new THREE.Mesh(torusGeo, torusMat);
      orbitalRing.position.copy(mainCore.position);
      orbitalRing.rotation.x = Math.PI / 3;
      orbitalRing.rotation.y = Math.PI / 6;
      coreGroup.add(orbitalRing);

      const leftGeo = new THREE.IcosahedronGeometry(2.1, 0);
      const leftMat = new THREE.MeshBasicMaterial({
        color: palette.coreSecondary,
        wireframe: true,
        transparent: true,
        opacity: 0.15
      });
      const leftCore = new THREE.Mesh(leftGeo, leftMat);
      leftCore.position.set(isMobile ? -5.5 : -12.5, -1.5, -9);
      coreGroup.add(leftCore);

      // 3. Lightweight Particle Constellation (pure GPU group rotation, zero per-frame buffer upload)
      const particleCount = isMobile ? 75 : 140;
      const pPositions = new Float32Array(particleCount * 3);
      const pColors = new Float32Array(particleCount * 3);
      const colorObjs = palette.particleColors.map(hex => new THREE.Color(hex));

      for (let i = 0; i < particleCount; i++) {
        pPositions[i * 3] = (Math.random() - 0.5) * 68;
        pPositions[i * 3 + 1] = (Math.random() - 0.5) * 38;
        pPositions[i * 3 + 2] = (Math.random() - 0.5) * 40 - 4;
        const c = colorObjs[i % colorObjs.length];
        pColors[i * 3] = c.r;
        pColors[i * 3 + 1] = c.g;
        pColors[i * 3 + 2] = c.b;
      }

      const particleGeo = new THREE.BufferGeometry();
      particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
      particleGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));

      const dotTexture = createSoftDotTexture();
      const particleMat = new THREE.PointsMaterial({
        size: isMobile ? 0.46 : 0.52,
        map: dotTexture,
        vertexColors: true,
        transparent: true,
        opacity: palette.particleOpacity,
        depthWrite: false,
        blending: isLightTheme() ? THREE.NormalBlending : THREE.AdditiveBlending
      });
      const particleField = new THREE.Points(particleGeo, particleMat);
      scene.add(particleField);

      const pointer = { targetX: 0, targetY: 0, currentX: 0, currentY: 0 };
      let scrollNorm = 0;
      let isScrolling = false;
      let scrollTimer = null;

      const onMouseMove = e => {
        if (isMobile) return;
        pointer.targetX = (e.clientX / window.innerWidth - 0.5) * 2;
        pointer.targetY = (e.clientY / window.innerHeight - 0.5) * 2;
      };

      const onScroll = () => {
        isScrolling = true;
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => { isScrolling = false; }, 110);
        const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        scrollNorm = Math.min(1, Math.max(0, window.scrollY / docH));
      };

      let resizeRaf = null;
      const onResize = () => {
        if (resizeRaf) return;
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          if (!renderer || !camera) return;
          camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
          camera.updateProjectionMatrix();
          renderer.setSize(window.innerWidth, window.innerHeight);
        });
      };

      const onThemeChanged = () => {
        const next = getPalette();
        if (scene && scene.fog) scene.fog.color.setHex(next.fogHex);
        if (renderer) renderer.setClearColor(next.bgHex, 0);
        waveMat.color.setHex(next.waveColor);
        waveMat.opacity = next.waveOpacity;
        icoMat.color.setHex(next.corePrimary);
        innerOctaMat.color.setHex(next.coreSecondary);
        torusMat.color.setHex(next.ringColor);
        leftMat.color.setHex(next.coreSecondary);

        const nextColors = next.particleColors.map(hex => new THREE.Color(hex));
        const colAttr = particleGeo.attributes.color;
        for (let i = 0; i < particleCount; i++) {
          const c = nextColors[i % nextColors.length];
          colAttr.setXYZ(i, c.r, c.g, c.b);
        }
        colAttr.needsUpdate = true;
        particleMat.opacity = next.particleOpacity;
        particleMat.blending = isLightTheme() ? THREE.NormalBlending : THREE.AdditiveBlending;
        particleMat.needsUpdate = true;
      };

      window.addEventListener('mousemove', onMouseMove, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onResize, { passive: true });
      window.addEventListener('themeChanged', onThemeChanged);

      let isPaused = false;
      const onVisibilityChange = () => {
        isPaused = document.hidden;
        if (!isPaused && !prefersReducedMotion && !animFrameId) {
          animFrameId = requestAnimationFrame(animate);
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);

      const clock = new THREE.Clock();
      let frameSkip = 0;

      function renderFrame(elapsed) {
        // Update wave terrain every 2nd frame & skip during rapid scrolling for 0% scroll stutter
        frameSkip = (frameSkip + 1) & 1;
        if (!isScrolling && frameSkip === 0) {
          const arr = wavePosAttr.array;
          for (let i = 0; i < arr.length; i += 3) {
            const bx = baseWavePositions[i];
            const bz = baseWavePositions[i + 2];
            arr[i + 1] =
              baseWavePositions[i + 1] +
              Math.sin(bx * 0.16 + elapsed * 0.85) * 0.9 +
              Math.cos(bz * 0.22 + elapsed * 0.65) * 0.6;
          }
          wavePosAttr.needsUpdate = true;
        }

        mainCore.rotation.x = elapsed * 0.14;
        mainCore.rotation.y = elapsed * 0.21;
        innerCore.rotation.x = -elapsed * 0.24;
        innerCore.rotation.z = elapsed * 0.18;
        orbitalRing.rotation.z = elapsed * 0.12;
        orbitalRing.rotation.x = Math.PI / 3 + Math.sin(elapsed * 0.4) * 0.12;
        leftCore.rotation.y = -elapsed * 0.15;
        leftCore.rotation.x = elapsed * 0.1;

        particleField.rotation.y = elapsed * 0.024;
        particleField.rotation.x = Math.sin(elapsed * 0.12) * 0.04;

        pointer.currentX += (pointer.targetX - pointer.currentX) * 0.06;
        pointer.currentY += (pointer.targetY - pointer.currentY) * 0.06;

        camera.position.x = pointer.currentX * 2.0;
        camera.position.y = 4.0 - pointer.currentY * 1.1 - scrollNorm * 2.4;
        camera.position.z = 26 - scrollNorm * 3.2;
        camera.lookAt(0, -scrollNorm * 1.3, -4);

        renderer.render(scene, camera);
      }

      function animate() {
        if (isPaused) {
          animFrameId = null;
          return;
        }
        animFrameId = requestAnimationFrame(animate);
        renderFrame(clock.getElapsedTime());
      }

      if (prefersReducedMotion) {
        renderFrame(0.5);
      } else {
        animate();
      }

      return true;
    } catch (err) {
      console.warn('Three.js 3D background error, using 2D canvas fallback:', err);
      return false;
    }
  }

  function startFallback2D(container) {
    if (!container) container = ensureVantaContainer();
    if (container.querySelector('canvas')) return;

    const canvas = document.createElement('canvas');
    canvas.id = 'hero3dCanvasFallback';
    canvas.style.cssText = 'position:fixed; inset:0; width:100vw; height:100vh; z-index:-1; pointer-events:none;';
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width, height;
    function resize() {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const particles = [];
    const count = Math.min(28, Math.max(12, Math.floor(window.innerWidth / 42)));
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        radius: Math.random() * 1.5 + 0.8,
        alpha: Math.random() * 0.36 + 0.14,
        color: i % 2 === 0 ? '#f43f5e' : '#22d3ee'
      });
    }

    function drawStaticOrFrame() {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.alpha;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    const isMobileOrCoarse = window.innerWidth < 900 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    // Draw once cleanly on mobile/touch so scroll stays locked at 60-120fps with zero GPU contention
    drawStaticOrFrame();
    if (isMobileOrCoarse) {
      window.addEventListener('resize', () => { resize(); drawStaticOrFrame(); }, { passive: true });
      return;
    }

    function animate() {
      if (!document.hidden) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.x = (p.x + p.vx + width) % width;
          p.y = (p.y + p.vy + height) % height;
        }
        drawStaticOrFrame();
      }
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }

  function loadThreeAndStart() {
    if (typeof THREE !== 'undefined') {
      if (!startThreeScene()) startFallback2D();
      return;
    }
    if (document.querySelector('script[data-wx-three="1"]')) return;
    const s = document.createElement('script');
    s.src = '/assets/js/three.r134.min.js';
    s.async = true;
    s.setAttribute('data-wx-three', '1');
    s.onload = () => {
      if (!startThreeScene()) startFallback2D();
    };
    s.onerror = () => startFallback2D();
    document.head.appendChild(s);
  }

  function init() {
    if (isAdminPage()) return;
    const bootScene = () => {
      const isMobileOrTouch = window.innerWidth < 900 ||
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (isMobileOrTouch) {
        startFallback2D();
        return;
      }
      loadThreeAndStart();
    };

    if ('requestIdleCallback' in window) {
      requestIdleCallback(bootScene, { timeout: 280 });
    } else {
      setTimeout(bootScene, 120);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
