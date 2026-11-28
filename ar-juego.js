/* =========================================================
   ar-juego.js — Minijuego WebAR "Ensamblaje de Núcleo / Arsenal 3D"
   Script clásico con defer. A-Frame se descarga SOLO al pulsar «Iniciar»
   (asegurarMotor): la carga inicial de la página queda en HTML + CSS,
   sin render loop ni raycasters, y el puntaje móvil de Lighthouse sube.
   Módulos internos:
     1. Almacen   → localStorage (récords + historial)
     2. Piezas    → construcción con geometrías compuestas A-Frame
     3. Componente "pieza-ar" → órbita, escaneo y ensamblaje (60 FPS,
        manipula object3D directamente, sin crear objetos por frame)
     4. Juego     → rondas, niveles, tiempo, puntaje
     5. UI        → HUD, overlay, tabla de datos, cámara
========================================================= */
(function () {
  'use strict';

  /* ======================= 1. ALMACÉN ======================= */
  var K = {
    puntaje: 'mejorPuntajeAR',
    tiempo: 'mejorTiempoAR',
    interacciones: 'totalInteraccionesAR',
    historial: 'historialAR'
  };
  var MAX_HISTORIAL = 50;

  var Almacen = {
    num: function (clave) {
      try {
        var v = parseFloat(localStorage.getItem(clave));
        return isFinite(v) ? v : null;
      } catch (e) { return null; }
    },
    setNum: function (clave, v) {
      try { localStorage.setItem(clave, String(v)); } catch (e) { /* cuota / privado */ }
    },
    historial: function () {
      try {
        var d = JSON.parse(localStorage.getItem(K.historial));
        return Array.isArray(d) ? d : [];
      } catch (e) { return []; }
    },
    guardarPartida: function (p) {
      var h = this.historial();
      p.numero = h.length ? Math.max.apply(null, h.map(function (x) { return x.numero || 0; })) + 1 : 1;
      h.push(p);
      if (h.length > MAX_HISTORIAL) h = h.slice(h.length - MAX_HISTORIAL);
      try { localStorage.setItem(K.historial, JSON.stringify(h)); } catch (e) {}
      var mejor = this.num(K.puntaje);
      if (mejor === null || p.puntaje > mejor) this.setNum(K.puntaje, p.puntaje);
      return p;
    },
    registrarTiempo: function (seg) {
      var mejor = this.num(K.tiempo);
      if (mejor === null || seg < mejor) { this.setNum(K.tiempo, seg); return true; }
      return false;
    },
    sumarInteraccion: function () {
      this.setNum(K.interacciones, (this.num(K.interacciones) || 0) + 1);
    },
    limpiar: function () {
      try { Object.keys(K).forEach(function (k) { localStorage.removeItem(K[k]); }); } catch (e) {}
    }
  };

  /* ======================= 2. PIEZAS ======================= */
  // Ancla del ensamblaje (frente a la cámara, a la altura de los ojos)
  var CENTRO = { x: 0, y: 1.55, z: -2.6 };

  // slot = posición/rotación final dentro del arsenal ensamblado (relativa al centro)
  var PIEZAS = [
    { id: 'nucleo', nombre: 'Núcleo central', color: '#22d3ee',
      slot: { p: [0, 0.02, 0], r: [0, 0, 0] } },
    { id: 'canon', nombre: 'Hoja / Cañón', color: '#c9d2ff',
      slot: { p: [0.48, 0.02, 0], r: [0, 0, 90] } },
    { id: 'anillo', nombre: 'Anillo estabilizador', color: '#fbbf24',
      slot: { p: [0.3, 0.02, 0], r: [0, 90, 0] } },
    { id: 'empunadura', nombre: 'Empuñadura', color: '#9d86ff',
      slot: { p: [-0.12, -0.24, 0], r: [0, 0, -16] } },
    { id: 'celda', nombre: 'Celda de energía', color: '#4ade80',
      slot: { p: [-0.3, 0.02, 0], r: [0, 0, 90] } }
  ];

  function ent(padre, attrs) {
    var e = document.createElement(attrs.tag || 'a-entity');
    Object.keys(attrs).forEach(function (k) { if (k !== 'tag') e.setAttribute(k, attrs[k]); });
    padre.appendChild(e);
    return e;
  }

  function mat(color, extra) {
    return 'shader: standard; color: ' + color + '; metalness: 0.65; roughness: 0.28; emissive: ' +
      color + '; emissiveIntensity: 0.12' + (extra || '');
  }

  // Construye la geometría compuesta de una pieza dentro de "raiz".
  // ghost=true → silueta holográfica (wireframe) para marcar el slot.
  function construir(raiz, id, color, ghost) {
    var m = ghost ? 'shader: flat; color: ' + color + '; wireframe: true; opacity: 0.22; transparent: true'
      : mat(color);
    var metal = ghost ? m : mat('#2a3560');
    switch (id) {
      case 'nucleo':
        ent(raiz, { geometry: 'primitive: octahedron; radius: 0.12', material: m, 'data-glow': '' });
        if (!ghost) ent(raiz, { geometry: 'primitive: sphere; radius: 0.17; segmentsWidth: 12; segmentsHeight: 8',
          material: 'shader: flat; color: ' + color + '; wireframe: true; opacity: 0.35; transparent: true' });
        break;
      case 'canon':
        ent(raiz, { geometry: 'primitive: cylinder; radius: 0.055; height: 0.6; segmentsRadial: 16', material: m });
        ent(raiz, { geometry: 'primitive: box; width: 0.03; height: 0.5; depth: 0.13', position: '0 0 0', material: metal });
        ent(raiz, { geometry: 'primitive: torus; radius: 0.065; radiusTubular: 0.014; segmentsTubular: 24',
          position: '0 0.3 0', rotation: '90 0 0', material: ghost ? m : mat('#22d3ee'), 'data-glow': '' });
        break;
      case 'anillo':
        ent(raiz, { geometry: 'primitive: torus; radius: 0.15; radiusTubular: 0.022; segmentsTubular: 32', material: m, 'data-glow': '' });
        [0, 90, 180, 270].forEach(function (a) {
          var rad = a * Math.PI / 180;
          ent(raiz, { geometry: 'primitive: box; width: 0.05; height: 0.05; depth: 0.03',
            position: (Math.cos(rad) * 0.15).toFixed(3) + ' ' + (Math.sin(rad) * 0.15).toFixed(3) + ' 0',
            material: metal });
        });
        break;
      case 'empunadura':
        ent(raiz, { geometry: 'primitive: box; width: 0.1; height: 0.3; depth: 0.11', material: m });
        ent(raiz, { geometry: 'primitive: box; width: 0.13; height: 0.035; depth: 0.12', position: '0 -0.16 0', material: metal });
        ent(raiz, { geometry: 'primitive: torus; radius: 0.055; radiusTubular: 0.01; arc: 180',
          position: '0.09 0.1 0', rotation: '0 0 -90', material: metal });
        break;
      case 'celda':
        ent(raiz, { geometry: 'primitive: cylinder; radius: 0.045; height: 0.18; segmentsRadial: 16',
          material: ghost ? m : mat(color, '; opacity: 0.9; transparent: true'), 'data-glow': '' });
        ent(raiz, { geometry: 'primitive: cylinder; radius: 0.055; height: 0.025', position: '0 0.1 0', material: metal });
        ent(raiz, { geometry: 'primitive: cylinder; radius: 0.055; height: 0.025', position: '0 -0.1 0', material: metal });
        break;
    }
  }

  /* ============ 3. COMPONENTE pieza-ar (órbita + ensamblaje) ============ */
  var TMP_V = null;

  function easeOutBack(t) {
    var c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  // Se registran cuando A-Frame ya está cargado (carga diferida, ver asegurarMotor)
  function registrarComponentes() {
  if (AFRAME.components['pieza-ar']) return;
  AFRAME.registerComponent('pieza-ar', {
    schema: {
      indice: { type: 'int', default: 0 }
    },
    init: function () {
      if (!TMP_V) TMP_V = new THREE.Vector3();
      this.def = PIEZAS[this.data.indice];
      this.estado = 'oculta';           // oculta | flotando | ensamblando | fijada
      this.t = 0;
      this.desde = new THREE.Vector3();
      this.desdeRot = new THREE.Euler();
      this.hasta = new THREE.Vector3(
        CENTRO.x + this.def.slot.p[0], CENTRO.y + this.def.slot.p[1], CENTRO.z + this.def.slot.p[2]);
      this.hastaRot = new THREE.Euler(
        THREE.MathUtils.degToRad(this.def.slot.r[0]),
        THREE.MathUtils.degToRad(this.def.slot.r[1]),
        THREE.MathUtils.degToRad(this.def.slot.r[2]));
      this.giro = new THREE.Vector3(0.6 + Math.random(), 0.9 + Math.random(), 0.3 + Math.random() * 0.6);
      this.el.object3D.visible = false;
    },

    // Prepara la pieza para una nueva ronda con la dificultad indicada
    lanzar: function (cfg) {
      this.estado = 'flotando';
      this.angulo = (this.data.indice / PIEZAS.length) * Math.PI * 2 + Math.random() * 0.6;
      this.radio = cfg.radioMin + Math.random() * (cfg.radioMax - cfg.radioMin);
      this.vel = cfg.velocidad * (0.85 + Math.random() * 0.4) * (Math.random() < 0.5 ? -1 : 1);
      this.alturaBase = CENTRO.y - 0.35 + Math.random() * 0.9;
      this.amp = cfg.amplitud;
      this.fase = Math.random() * Math.PI * 2;
      this.tiempo = 0;
      this.el.object3D.visible = true;
      this.el.object3D.scale.setScalar(1);
      this.objetivo().classList.add('interactivo');
      this.brillo(0.12);
      this.el.removeAttribute('data-escaneada');
    },

    // El raycaster de A-Frame solo prueba las mallas propias de cada entidad marcada,
    // por eso la clase .interactivo va en la esfera de colisión (hija) y los eventos
    // burbujean hasta la raíz de la pieza.
    objetivo: function () {
      return this.el.querySelector('[data-colision]') || this.el;
    },

    ocultar: function () {
      this.estado = 'oculta';
      this.el.object3D.visible = false;
      this.objetivo().classList.remove('interactivo');
    },

    activar: function () {
      if (this.estado !== 'flotando') return false;
      this.estado = 'ensamblando';
      this.t = 0;
      this.desde.copy(this.el.object3D.position);
      this.desdeRot.copy(this.el.object3D.rotation);
      this.objetivo().classList.remove('interactivo');
      this.brillo(1.4);
      return true;
    },

    brillo: function (intensidad) {
      this.el.object3D.traverse(function (o) {
        if (o.isMesh && o.material && o.material.emissive) {
          var glow = o.el && o.el.hasAttribute('data-glow');
          o.material.emissiveIntensity = glow ? intensidad : intensidad * 0.35;
        }
      });
    },

    tick: function (t, dtMs) {
      if (this.estado === 'oculta' || this.estado === 'fijada') return;
      var dt = Math.min(dtMs / 1000, 0.05);
      var o = this.el.object3D;

      if (this.estado === 'flotando') {
        this.tiempo += dt;
        this.angulo += this.vel * dt;
        o.position.set(
          CENTRO.x + Math.cos(this.angulo) * this.radio,
          this.alturaBase + Math.sin(this.tiempo * 1.6 + this.fase) * this.amp,
          CENTRO.z + Math.sin(this.angulo) * this.radio * 0.7);
        o.rotation.x += this.giro.x * dt;
        o.rotation.y += this.giro.y * dt;
        o.rotation.z += this.giro.z * dt;
        // Pulso visual cuando el cursor la está escaneando
        var s = this.el.hasAttribute('data-escaneada') ? 1.18 + Math.sin(t / 90) * 0.04 : 1;
        o.scale.setScalar(o.scale.x + (s - o.scale.x) * Math.min(1, dt * 12));
        return;
      }

      // estado === 'ensamblando': gira 2 vueltas y vuela a su slot
      this.t = Math.min(1, this.t + dt / 0.95);
      var k = easeOutBack(this.t);
      o.position.lerpVectors(this.desde, this.hasta, k);
      var vueltas = (1 - this.t) * Math.PI * 4;
      o.rotation.set(
        this.desdeRot.x + (this.hastaRot.x - this.desdeRot.x) * this.t,
        this.hastaRot.y + vueltas,
        this.desdeRot.z + (this.hastaRot.z - this.desdeRot.z) * this.t);
      o.scale.setScalar(1 + Math.sin(this.t * Math.PI) * 0.35);
      if (this.t >= 1) {
        o.position.copy(this.hasta);
        o.rotation.copy(this.hastaRot);
        o.scale.setScalar(1);
        this.estado = 'fijada';
        this.brillo(0.55);
        this.el.emit('pieza-fijada', { id: this.def.id });
      }
    }
  });

  // Reloj de juego: componente en <a-scene>, corre dentro del render loop
  AFRAME.registerComponent('reloj-ar', {
    tick: function (t, dtMs) { if (hookTick) hookTick(t, dtMs); }
  });

  }

  var hookTick = null;

  function refrescarRaycasters() {
    document.querySelectorAll('[raycaster]').forEach(function (el) {
      var rc = el.components && el.components.raycaster;
      if (rc && rc.refreshObjects) rc.refreshObjects();
    });
  }

  /* ======================= 4 + 5. JUEGO Y UI ======================= */
  function nivelCfg(n) {
    return {
      limite: Math.max(25, 45 - (n - 1) * 3),
      velocidad: 0.35 + (n - 1) * 0.14,
      radioMin: 1.0 + Math.min(0.6, (n - 1) * 0.08),
      radioMax: 1.7 + Math.min(0.9, (n - 1) * 0.12),
      amplitud: 0.12 + Math.min(0.35, (n - 1) * 0.05)
    };
  }

  function fmtSeg(s) { return (Math.round(s * 10) / 10).toFixed(1) + ' s'; }
  function fmtFecha(ts) {
    try {
      return new Date(ts).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });
    } catch (e) { return new Date(ts).toLocaleString(); }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var $ = function (id) { return document.getElementById(id); };
    var plantilla = $('tpl-escena-ar');
    if (!plantilla) return;
    var escena = null;
    var URL_AFRAME = 'https://aframe.io/releases/1.6.0/aframe.min.js';

    var ui = {
      piezas: $('hud-piezas'), nivel: $('hud-nivel'), puntaje: $('hud-puntaje'),
      tiempo: $('hud-tiempo'), barra: $('hud-barra'), record: $('hud-record'),
      escaneo: $('hud-escaneo'), overlay: $('ar-overlay'), ovTitulo: $('ar-ov-titulo'),
      ovTexto: $('ar-ov-texto'), ovMain: $('ar-ov-main'), ovSec: $('ar-ov-sec'),
      btnIniciar: $('btn-ar-iniciar'), btnLimpiar: $('btn-ar-limpiar'), btnCamara: $('btn-ar-camara'),
      recPuntaje: $('rec-puntaje'), recTiempo: $('rec-tiempo'), recInter: $('rec-interacciones'),
      recPartidas: $('rec-partidas'), tabla: $('tabla-ar-cuerpo'), tablaVacia: $('tabla-ar-vacia'),
      vivo: $('ar-vivo'), contenedor: $('ar-escena-wrap')
    };

    var juego = {
      estado: 'inactivo',  // inactivo | jugando | ronda-completa | fin
      nivel: 1, puntaje: 0, restante: 45, limite: 45,
      piezasRonda: 0, piezasTotal: 0, interacciones: 0, inicio: 0, rondaInicio: 0
    };
    var piezas = [];
    var fantasmas = null;
    var marco = null;

    /* ---------- Construcción de la escena ---------- */
    function construirEscena() {
      var mundo = $('ar-mundo');

      // Plataforma del núcleo + marco holográfico
      marco = ent(mundo, { position: CENTRO.x + ' ' + CENTRO.y + ' ' + CENTRO.z });
      ent(marco, { geometry: 'primitive: ring; radiusInner: 0.62; radiusOuter: 0.66; segmentsTheta: 64',
        rotation: '-90 0 0', position: '0 -0.55 0', material: 'shader: flat; color: #9d86ff; opacity: 0.7; transparent: true; side: double' });
      ent(marco, { geometry: 'primitive: cylinder; radius: 0.6; height: 0.04; segmentsRadial: 48', position: '0 -0.58 0',
        material: mat('#141b34') });
      ent(marco, { geometry: 'primitive: torus; radius: 0.62; radiusTubular: 0.006; segmentsTubular: 64',
        rotation: '90 0 0', position: '0 -0.55 0', material: 'shader: flat; color: #22d3ee',
        animation: 'property: rotation; to: 90 360 0; loop: true; dur: 9000; easing: linear' });
      ent(marco, { tag: 'a-entity', light: 'type: point; color: #9d86ff; intensity: 1.2; distance: 3', position: '0 0.2 0.4' });

      // Siluetas de los slots
      fantasmas = ent(marco, { id: 'ar-fantasmas' });
      PIEZAS.forEach(function (p) {
        var g = ent(fantasmas, {
          position: p.slot.p.join(' '),
          rotation: p.slot.r.join(' ')
        });
        construir(g, p.id, p.color, true);
      });

      // Piezas interactivas
      PIEZAS.forEach(function (p, i) {
        var raiz = ent(mundo, { 'pieza-ar': 'indice: ' + i, 'data-pieza': p.id });
        // Esfera de colisión amplia (invisible) para que el raycaster sea cómodo
        ent(raiz, { geometry: 'primitive: sphere; radius: 0.3; segmentsWidth: 8; segmentsHeight: 6',
          material: 'shader: flat; opacity: 0; transparent: true; depthWrite: false', 'data-colision': '' });
        construir(raiz, p.id, p.color, false);

        raiz.addEventListener('mouseenter', function () {
          var c = raiz.components['pieza-ar'];
          if (juego.estado !== 'jugando' || !c || c.estado !== 'flotando') return;
          if (!raiz.hasAttribute('data-escaneada')) {
            raiz.setAttribute('data-escaneada', '');
            contarInteraccion();
          }
          ui.escaneo.textContent = 'Escaneando: ' + p.nombre;
          ui.escaneo.hidden = false;
        });
        raiz.addEventListener('mouseleave', function () {
          raiz.removeAttribute('data-escaneada');
          ui.escaneo.hidden = true;
        });
        raiz.addEventListener('click', function () { activarPieza(raiz); });
        raiz.addEventListener('pieza-fijada', alFijar);
        piezas.push(raiz);
      });
    }

    /* ---------- Lógica ---------- */
    function contarInteraccion() {
      juego.interacciones++;
      Almacen.sumarInteraccion();
      pintarRecords();
    }

    function activarPieza(raiz) {
      if (juego.estado !== 'jugando') return;
      var c = raiz.components['pieza-ar'];
      if (!c || !c.activar()) return;
      contarInteraccion();
      juego.piezasRonda++;
      juego.piezasTotal++;
      juego.puntaje += 100 * juego.nivel;
      ui.escaneo.hidden = true;
      refrescarRaycasters();
      anunciar(c.def.nombre + ' activada. ' + juego.piezasRonda + ' de 5.');
      pintarHud();
      if (juego.piezasRonda === PIEZAS.length) {
        juego.estado = 'ensamblando-final';
      }
    }

    function alFijar() {
      var fijadas = piezas.filter(function (p) { return p.components['pieza-ar'].estado === 'fijada'; }).length;
      if (fijadas === PIEZAS.length && juego.estado === 'ensamblando-final') completarRonda();
    }

    function iniciarRonda() {
      var cfg = nivelCfg(juego.nivel);
      juego.limite = cfg.limite;
      juego.restante = cfg.limite;
      juego.piezasRonda = 0;
      juego.rondaInicio = performance.now();
      piezas.forEach(function (p) { p.components['pieza-ar'].lanzar(cfg); });
      fantasmas.object3D.visible = true;
      refrescarRaycasters();
      juego.estado = 'jugando';
      ocultarOverlay();
      pintarHud();
      anunciar('Nivel ' + juego.nivel + '. Tienes ' + cfg.limite + ' segundos para ensamblar 5 piezas.');
    }

    function iniciarPartida() {
      if (juego.estado === 'jugando' || juego.estado === 'ensamblando-final' || juego.estado === 'ronda-completa') {
        if (juego.piezasTotal > 0) finPartida('Reiniciada', true);
      }
      juego.nivel = 1; juego.puntaje = 0; juego.piezasTotal = 0; juego.interacciones = 0;
      juego.inicio = performance.now();
      iniciarRonda();
      ui.btnIniciar.textContent = 'Reiniciar';
    }

    function completarRonda() {
      var usado = juego.limite - juego.restante;
      var bonus = Math.ceil(juego.restante) * 10 * juego.nivel;
      juego.puntaje += bonus;
      var esRecord = Almacen.registrarTiempo(Math.round(usado * 10) / 10);
      juego.estado = 'ronda-completa';
      pintarHud(); pintarRecords();
      mostrarOverlay(
        '¡Arsenal ensamblado!',
        'Nivel ' + juego.nivel + ' completado en ' + fmtSeg(usado) + '. Bonus de tiempo +' + bonus +
          '. ' + (esRecord ? '¡Nuevo récord de tiempo! ' : '') + 'El siguiente nivel es más rápido.',
        'Siguiente nivel', 'Terminar y guardar');
      anunciar('Ronda completada. Puntaje ' + juego.puntaje + '.');
    }

    function finPartida(motivo, silencioso) {
      var duracion = (performance.now() - juego.inicio) / 1000;
      var mejorAntes = Almacen.num(K.puntaje);
      var partida = Almacen.guardarPartida({
        fecha: Date.now(),
        puntaje: juego.puntaje,
        nivel: juego.nivel,
        piezas: juego.piezasTotal,
        restante: Math.max(0, Math.round(juego.restante * 10) / 10),
        duracion: Math.round(duracion * 10) / 10,
        interacciones: juego.interacciones,
        resultado: motivo
      });
      juego.estado = 'fin';
      piezas.forEach(function (p) {
        var c = p.components['pieza-ar'];
        if (c.estado !== 'fijada') c.ocultar();
      });
      refrescarRaycasters();
      pintarTabla(partida.numero); pintarRecords(); pintarHud();
      if (!silencioso) {
        var record = mejorAntes === null || juego.puntaje > mejorAntes;
        mostrarOverlay(
          motivo === 'Tiempo agotado' ? '¡Tiempo agotado!' : 'Partida guardada',
          'Puntaje ' + juego.puntaje + ' · Nivel ' + juego.nivel + ' · ' + juego.piezasTotal + ' piezas ensambladas' +
            '.' + (record && juego.puntaje > 0 ? ' ¡Nuevo récord!' : ''),
          'Jugar de nuevo', null);
        ui.btnIniciar.textContent = 'Iniciar';
      }
    }

    /* ---------- Temporizador (sistema A-Frame: corre con el render loop) ---------- */
    hookTick = function (t, dtMs) {
      if (juego.estado !== 'jugando') return;
      juego.restante -= Math.min(dtMs / 1000, 0.1);
      if (juego.restante <= 0) {
        juego.restante = 0;
        pintarHud();
        finPartida('Tiempo agotado');
        return;
      }
      pintarTiempo();
    };

    /* ---------- UI ---------- */
    var ultimoSeg = -1;
    function pintarTiempo() {
      var seg = Math.ceil(juego.restante);
      ui.barra.style.transform = 'scaleX(' + Math.max(0, juego.restante / juego.limite).toFixed(4) + ')';
      if (seg !== ultimoSeg) {
        ultimoSeg = seg;
        ui.tiempo.textContent = seg + ' s';
        ui.contenedor.classList.toggle('is-urgente', seg <= 10 && juego.estado === 'jugando');
      }
    }

    function pintarHud() {
      ui.piezas.textContent = juego.piezasRonda + '/5';
      ui.nivel.textContent = juego.nivel;
      ui.puntaje.textContent = juego.puntaje;
      ultimoSeg = -1;
      pintarTiempo();
    }

    function pintarRecords() {
      var mp = Almacen.num(K.puntaje), mt = Almacen.num(K.tiempo), ti = Almacen.num(K.interacciones);
      var h = Almacen.historial();
      ui.recPuntaje.textContent = mp === null ? '—' : mp;
      ui.recTiempo.textContent = mt === null ? '—' : fmtSeg(mt);
      ui.recInter.textContent = ti === null ? '0' : ti;
      ui.recPartidas.textContent = h.length;
      ui.record.textContent = mp === null ? '—' : mp;
    }

    function celda(fila, texto, etiqueta) {
      var td = document.createElement('td');
      td.textContent = texto;
      td.setAttribute('data-label', etiqueta);
      fila.appendChild(td);
    }

    function pintarTabla(resaltar) {
      var h = Almacen.historial().slice().reverse();
      var mejor = Almacen.num(K.puntaje);
      ui.tabla.textContent = '';
      ui.tablaVacia.hidden = h.length > 0;
      h.forEach(function (p) {
        var tr = document.createElement('tr');
        if (p.numero === resaltar) tr.className = 'is-nueva';
        if (mejor !== null && p.puntaje === mejor && p.puntaje > 0) tr.classList.add('is-record');
        celda(tr, '#' + p.numero, 'Partida');
        celda(tr, fmtFecha(p.fecha), 'Fecha y hora');
        celda(tr, p.puntaje, 'Puntaje');
        celda(tr, p.nivel, 'Nivel');
        celda(tr, p.piezas, 'Piezas');
        celda(tr, fmtSeg(p.restante), 'Tiempo restante');
        celda(tr, fmtSeg(p.duracion), 'Duración');
        celda(tr, p.interacciones, 'Interacciones');
        celda(tr, p.resultado || '—', 'Resultado');
        ui.tabla.appendChild(tr);
      });
    }

    var accionMain = null, accionSec = null;
    function mostrarOverlay(titulo, texto, main, sec) {
      ui.ovTitulo.textContent = titulo;
      ui.ovTexto.textContent = texto;
      ui.ovMain.textContent = main;
      ui.ovSec.hidden = !sec;
      if (sec) ui.ovSec.textContent = sec;
      ui.overlay.hidden = false;
      ui.ovMain.focus({ preventScroll: true });
    }
    function ocultarOverlay() { ui.overlay.hidden = true; }

    ui.ovMain.addEventListener('click', function () {
      if (juego.estado === 'ronda-completa') { juego.nivel++; iniciarRonda(); }
      else conMotor(iniciarPartida);
    });
    ui.ovSec.addEventListener('click', function () {
      if (juego.estado === 'ronda-completa') finPartida('Terminada');
    });
    ui.btnIniciar.addEventListener('click', function () { conMotor(iniciarPartida); });

    // Limpieza en dos pasos (sin diálogos bloqueantes)
    var confirmTimer = null;
    ui.btnLimpiar.addEventListener('click', function () {
      if (!ui.btnLimpiar.classList.contains('is-confirmar')) {
        ui.btnLimpiar.classList.add('is-confirmar');
        ui.btnLimpiar.textContent = '¿Confirmar limpieza?';
        confirmTimer = setTimeout(function () {
          ui.btnLimpiar.classList.remove('is-confirmar');
          ui.btnLimpiar.textContent = 'Limpiar métricas';
        }, 3500);
        return;
      }
      clearTimeout(confirmTimer);
      Almacen.limpiar();
      ui.btnLimpiar.classList.remove('is-confirmar');
      ui.btnLimpiar.textContent = 'Limpiar métricas';
      pintarRecords(); pintarTabla();
      anunciar('Métricas y récords eliminados.');
    });

    /* ---------- Cámara (passthrough por webcam) ---------- */
    var stream = null;
    var cielo = null, suelo = null; // existen cuando la escena se inserta
    function camaraOn() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        anunciar('Este navegador no permite usar la cámara. Sigue jugando en modo escritorio.');
        mostrarAviso('Tu navegador no permite acceso a la cámara (requiere HTTPS o localhost). El modo escritorio sigue activo.');
        return;
      }
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        .then(function (s) {
          stream = s;
          var v = $('ar-video');
          v.srcObject = s;
          v.hidden = false;
          return v.play();
        })
        .then(function () {
          cielo.setAttribute('visible', false);
          suelo.setAttribute('visible', false);
          ui.contenedor.classList.add('is-camara');
          ui.btnCamara.setAttribute('aria-pressed', 'true');
          ui.btnCamara.textContent = 'Desactivar cámara';
          mostrarAviso('');
        })
        .catch(function (err) {
          console.warn('[AR] Cámara no disponible:', err);
          mostrarAviso('No se pudo abrir la cámara (' + (err && err.name ? err.name : 'error') + '). Seguimos en modo escritorio.');
        });
    }
    function camaraOff() {
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
      var v = $('ar-video');
      v.srcObject = null; v.hidden = true;
      cielo.setAttribute('visible', true);
      suelo.setAttribute('visible', true);
      ui.contenedor.classList.remove('is-camara');
      ui.btnCamara.setAttribute('aria-pressed', 'false');
      ui.btnCamara.textContent = 'Activar cámara AR';
    }
    ui.btnCamara.addEventListener('click', function () {
      if (stream) camaraOff(); else conMotor(camaraOn);
    });

    function mostrarAviso(t) {
      var a = $('ar-aviso');
      a.textContent = t;
      a.hidden = !t;
    }

    function anunciar(t) { ui.vivo.textContent = t; }

    /* ---------- Tema: color del cielo virtual ---------- */
    function temaEscena() {
      if (!cielo) return;
      var oscuro = document.documentElement.getAttribute('data-theme') === 'dark';
      cielo.setAttribute('color', oscuro ? '#0b1020' : '#d9dcf2');
      suelo.setAttribute('material', 'color', oscuro ? '#2a3560' : '#9aa3d6');
    }
    document.addEventListener('tema:cambio', temaEscena);

    // Libera la cámara al salir
    window.addEventListener('pagehide', function () { if (stream) camaraOff(); });

    /* ---------- Carga diferida del motor A-Frame ---------- */
    var motor = null;
    function cargarScript(src) {
      return new Promise(function (ok, falla) {
        var s = document.createElement('script');
        s.src = src;
        s.onload = ok;
        s.onerror = function () { falla(new Error('No se pudo cargar ' + src)); };
        document.head.appendChild(s);
      });
    }
    function bloquearBotones(b) { ui.ovMain.disabled = b; ui.btnIniciar.disabled = b; ui.btnCamara.disabled = b; }

    function asegurarMotor() {
      if (motor) return motor;
      bloquearBotones(true);
      mostrarOverlay('Preparando la escena', 'Cargando el motor 3D (A-Frame)…', 'Cargando…', null);
      anunciar('Cargando el motor 3D.');
      motor = (window.AFRAME ? Promise.resolve() : cargarScript(URL_AFRAME))
        .then(function () {
          registrarComponentes();
          $('ar-video').after(plantilla.content.cloneNode(true));
          escena = ui.contenedor.querySelector('a-scene');
          cielo = $('ar-cielo'); suelo = $('ar-suelo');
          return new Promise(function (ok) {
            if (escena.hasLoaded) ok(); else escena.addEventListener('loaded', ok, { once: true });
          });
        })
        .then(function () {
          construirEscena();
          temaEscena();
          bloquearBotones(false);
          overlayInicial();
        })
        .catch(function (err) {
          console.error('[AR]', err);
          motor = null;
          bloquearBotones(false);
          mostrarOverlay('No se pudo cargar A-Frame', 'Revisa tu conexión a internet e inténtalo de nuevo.', 'Reintentar', null);
          throw err;
        });
      return motor;
    }
    function conMotor(accion) { asegurarMotor().then(accion).catch(function () {}); }

    function overlayInicial() {
      mostrarOverlay('Ensamblaje de Núcleo',
        'Escanea las 5 piezas flotantes con el cursor (clic, toque o mirada sostenida) antes de que acabe el tiempo. ' +
        'Cada pieza vuela a su silueta holográfica para armar el arsenal.',
        'Iniciar partida', null);
    }

    // Estado inicial: HUD, récords y tabla sin cargar A-Frame
    pintarHud(); pintarRecords(); pintarTabla();
    overlayInicial();
  });
})();
