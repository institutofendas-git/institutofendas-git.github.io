// Figurinhas com som: corta um trecho de vídeo (até 5s, com o áudio) ou só o áudio (até 10s)
// para usar no editor de figurinhas do WhatsApp. Tudo roda no aparelho de quem usa.
const LIMITE = { video: 4.9, audio: 9.8 }; // WhatsApp aceita 5s e 10s; a folga cobre o atraso da gravação
const LADO = 512;                       // figurinha não passa de 512px
const $ = s => document.querySelector(s);
const form = $('#form'), link = $('#link'), msg = $('#msg'), msg2 = $('#msg2'), escolha = $('#escolha');
const editor = $('#editor'), video = $('#video'), inicio = $('#inicio'), duracao = $('#duracao');
const resultado = $('#resultado'), barra = $('#barra'), gerar = $('#gerar'), botaoSom = $('#som');

let urlFonte = null, urlSaida = null, arquivoSaida = null;
let buffer = null, temSom = true, soAudio = false, gravando = false, ouvindo = false;
let ctx = null, fonteVideo = null, alto = null, destino = null;

const avisa = (t, erro, el = msg) => { el.textContent = t; el.classList.toggle('erro', !!erro); };
const fmt = s => s.toFixed(1).replace('.', ',') + 's';
const modo = () => document.querySelector('input[name=modo]:checked').value;
const duracaoTotal = () => (isFinite(video.duration) && video.duration > 0) ? video.duration : (buffer ? buffer.duration : 0);
const contexto = () => ctx || (ctx = new (window.AudioContext || window.webkitAudioContext)());

// ---------- buscar o vídeo no X (mesma lógica do criador de figurinhas) ----------
function idDoLink(t) {
  const m = String(t).match(/(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com|fixupx\.com)\/[^/]+\/status(?:es)?\/(\d+)/i)
    || String(t).match(/^\s*(\d{10,25})\s*$/);
  return m && m[1];
}
async function json(u) {
  const r = await fetch(u);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function midias(id) {
  try {
    const d = await json(`https://api.fxtwitter.com/i/status/${id}`);
    const t = d.tweet || {};
    const vs = (t.media && t.media.videos) || [];
    if (vs.length) return vs.map(v => ({ url: leve(v), capa: v.thumbnail_url, gif: v.type === 'gif' }));
    if (t.media) return [];
  } catch (e) { console.warn('fxtwitter', e); }
  const d = await json(`https://api.vxtwitter.com/i/status/${id}`);
  return (d.media_extended || []).filter(m => m.type === 'video' || m.type === 'gif')
    .map(m => ({ url: m.url, capa: m.thumbnail_url, gif: m.type === 'gif' }));
}
function leve(v) {
  const mp4 = (v.variants || []).filter(x => /mp4/.test(x.content_type || x.url) && x.bitrate)
    .sort((a, b) => a.bitrate - b.bitrate);
  const ok = mp4.find(x => x.bitrate >= 800000) || mp4[mp4.length - 1];
  return (ok && ok.url) || v.url;
}
async function baixa(u) {
  const r = await fetch(u, { referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.blob();
}

// ---------- carregar a fonte ----------
async function carrega(blob) {
  if (urlFonte) URL.revokeObjectURL(urlFonte);
  resultado.hidden = true; avisa('', false, msg2);
  soAudio = /^audio\//.test(blob.type || '');
  // O áudio decodificado serve para saber se há som e para recortar o "só o som".
  buffer = null;
  try { buffer = await contexto().decodeAudioData(await blob.arrayBuffer()); } catch (e) { console.warn('sem áudio decodificável', e); }
  temSom = !!buffer && temAlgumSom(buffer);
  urlFonte = URL.createObjectURL(blob);
  video.src = urlFonte;
  await new Promise((ok, falha) => {
    video.onloadedmetadata = ok;
    video.onerror = () => falha(new Error('Não deu para abrir esse arquivo.'));
  });
  if (!video.videoWidth) soAudio = true;
  if (soAudio && !temSom) throw new Error('Não consegui ler o som desse arquivo.');
  $('#prev').classList.toggle('audio', soAudio);
  $('#sem-som').hidden = temSom;
  botaoSom.hidden = !temSom;
  $('#l-video').setAttribute('aria-disabled', soAudio);
  $('#l-audio').setAttribute('aria-disabled', !temSom);
  document.querySelector(`input[name=modo][value=${soAudio ? 'audio' : (temSom ? modo() : 'video')}]`).checked = true;
  ajustaModo(true);
  editor.hidden = false;
  video.play().catch(() => {});
}
function temAlgumSom(b) {
  const c = b.getChannelData(0);
  for (let i = 0; i < c.length; i += 97) if (Math.abs(c[i]) > 0.002) return true;
  return false;
}

// ---------- trecho ----------
function ajustaModo(zera) {
  const tot = duracaoTotal(), max = Math.min(LIMITE[modo()], tot);
  duracao.max = max.toFixed(1);
  duracao.min = Math.min(0.5, max).toFixed(1);
  duracao.value = max.toFixed(1); // ao trocar de tipo, já vem com o máximo
  if (zera) inicio.value = 0;
  $('#opcoes-video').hidden = modo() !== 'video';
  ajustaInicio();
}
function ajustaInicio() {
  inicio.max = Math.max(0, duracaoTotal() - +duracao.value).toFixed(1);
  if (+inicio.value > +inicio.max) inicio.value = inicio.max;
  inicio.disabled = +inicio.max === 0;
  trecho();
}
function trecho() {
  const a = +inicio.value, d = Math.min(+duracao.value, duracaoTotal() - a);
  $('#trecho-txt').textContent = `${fmt(a)} a ${fmt(a + d)}`;
  $('#dur-txt').textContent = fmt(d) + ` (máx. ${fmt(LIMITE[modo()])})`;
  return [a, d];
}
document.querySelectorAll('input[name=modo]').forEach(r => r.addEventListener('change', () => ajustaModo(false)));
duracao.addEventListener('input', ajustaInicio);
inicio.addEventListener('input', () => { trecho(); video.currentTime = +inicio.value; });
video.addEventListener('timeupdate', () => {
  if (gravando) return;
  const [a, d] = trecho();
  if (video.currentTime >= a + d - 0.05 || video.currentTime < a - 0.2) video.currentTime = a;
});

// ---------- som da prévia ----------
// O som do vídeo passa pelo Web Audio: assim dá para ouvir na prévia e gravar junto com a imagem.
function ligaGrafo() {
  if (fonteVideo) return;
  const c = contexto();
  fonteVideo = c.createMediaElementSource(video);
  alto = c.createGain(); alto.gain.value = 0;
  destino = c.createMediaStreamDestination();
  fonteVideo.connect(alto).connect(c.destination);
  fonteVideo.connect(destino);
  video.muted = false;
}
function ouvir(sim) {
  ouvindo = sim;
  ligaGrafo(); contexto().resume();
  alto.gain.value = sim ? 1 : 0;
  botaoSom.textContent = sim ? '🔊 Com som' : '🔇 Ouvir';
  video.play().catch(() => {});
}
botaoSom.addEventListener('click', () => ouvir(!ouvindo));

// ---------- gravar ----------
const TIPOS_VIDEO = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs="avc1,mp4a"', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
const TIPOS_AUDIO = ['audio/mp4;codecs=mp4a.40.2']; // só AAC; sem ele sai WAV
const suporta = ts => window.MediaRecorder && ts.find(t => MediaRecorder.isTypeSupported(t));
const espera = (el, ev) => new Promise(ok => el.addEventListener(ev, ok, { once: true }));
async function vaiPara(t) {
  if (Math.abs(video.currentTime - t) < 0.001) return;
  const p = espera(video, 'seeked'); video.currentTime = t; await p;
}
const progresso = f => { barra.firstElementChild.style.width = Math.min(100, f * 100) + '%'; };

function grava(stream, tipo, opcoes) {
  const rec = new MediaRecorder(stream, tipo ? { mimeType: tipo, ...opcoes } : opcoes);
  const pedacos = [];
  rec.ondataavailable = e => e.data.size && pedacos.push(e.data);
  const fim = new Promise(ok => rec.onstop = () => ok(new Blob(pedacos, { type: (rec.mimeType || tipo || '').split(';')[0] })));
  return { rec, fim };
}

async function gravaVideo(a, d) {
  ligaGrafo(); await contexto().resume();
  const quad = $('#formato').value === 'quad';
  const vw = video.videoWidth, vh = video.videoHeight;
  let sx = 0, sy = 0, sw = vw, sh = vh;
  if (quad) { const m = Math.min(vw, vh); sx = (vw - m) / 2; sy = (vh - m) / 2; sw = sh = m; }
  const k = Math.min(1, LADO / Math.max(sw, sh));
  const par = n => Math.max(2, Math.round(n * k / 2) * 2); // H.264 pede medidas pares
  const cv = document.createElement('canvas'); cv.width = par(sw); cv.height = par(sh);
  const cx = cv.getContext('2d');
  const desenha = () => cx.drawImage(video, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  const tipo = suporta(TIPOS_VIDEO);
  const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...destino.stream.getAudioTracks()]);
  const { rec, fim } = grava(stream, tipo, { videoBitsPerSecond: 2500000, audioBitsPerSecond: 128000 });

  gravando = true; video.loop = false; video.pause();
  await vaiPara(a); desenha();
  const tocando = espera(video, 'playing');
  await video.play(); await tocando;
  rec.start();
  await new Promise(ok => {
    const passo = () => {
      desenha(); progresso((video.currentTime - a) / d);
      if (video.currentTime >= a + d - 0.04 || video.ended || video.paused) return ok();
      requestAnimationFrame(passo);
    };
    passo();
  });
  rec.stop(); video.pause();
  const blob = await fim;
  gravando = false; video.loop = true;
  return { blob, w: cv.width, h: cv.height };
}

function recorta(a, d) {
  const sr = buffer.sampleRate, ini = Math.floor(a * sr), n = Math.min(Math.floor(d * sr), buffer.length - ini);
  const out = contexto().createBuffer(buffer.numberOfChannels, n, sr);
  const f = Math.min(Math.floor(sr * 0.012), n >> 1); // 12ms de entrada e saída para não estalar
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const s = buffer.getChannelData(c).subarray(ini, ini + n), o = out.getChannelData(c);
    o.set(s);
    for (let i = 0; i < f; i++) { o[i] *= i / f; o[n - 1 - i] *= i / f; }
  }
  return out;
}

async function gravaAudio(a, d) {
  const pedaco = recorta(a, d);
  const tipo = suporta(TIPOS_AUDIO);
  if (!tipo) return { blob: wav(pedaco), ext: 'wav' };
  const c = contexto(); await c.resume();
  const dst = c.createMediaStreamDestination();
  const src = c.createBufferSource(); src.buffer = pedaco; src.connect(dst);
  if (ouvindo) src.connect(c.destination);
  const { rec, fim } = grava(dst.stream, tipo, { audioBitsPerSecond: 128000 });
  rec.start();
  await new Promise(ok => setTimeout(ok, 120));
  const t0 = c.currentTime;
  src.start();
  const tick = setInterval(() => progresso((c.currentTime - t0) / d), 100);
  await new Promise(ok => src.onended = ok);
  await new Promise(ok => setTimeout(ok, 120));
  clearInterval(tick); rec.stop();
  return { blob: await fim, ext: 'm4a' };
}

function wav(b) {
  const ch = Math.min(2, b.numberOfChannels), n = b.length, sr = b.sampleRate;
  const v = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const txt = (o, s) => [...s].forEach((x, i) => v.setUint8(o + i, x.charCodeAt(0)));
  txt(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); txt(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const cs = [...Array(ch)].map((_, i) => b.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, cs[c][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return new Blob([v], { type: 'audio/wav' });
}

gerar.addEventListener('click', async () => {
  const [a, d] = trecho(), m = modo();
  if (m === 'video' && !window.MediaRecorder) return avisa('Esse navegador não consegue gravar vídeo. Abra a página no Safari ou no Chrome atualizado.', true, msg2);
  gerar.disabled = true; barra.hidden = false; progresso(0); avisa('', false, msg2);
  gerar.textContent = m === 'video' ? 'Gravando o trecho…' : 'Cortando o som…';
  try {
    let blob, ext, info;
    if (m === 'video') {
      const r = await gravaVideo(a, d);
      blob = r.blob; ext = /webm/.test(blob.type) ? 'webm' : 'mp4'; info = `${r.w}×${r.h} · ${fmt(d)}`;
    } else {
      ({ blob, ext } = await gravaAudio(a, d)); info = fmt(d);
    }
    mostra(blob, ext, m, info);
  } catch (e) {
    console.error(e);
    avisa('Deu um erro ao criar: ' + e.message, true, msg2);
    gravando = false; video.loop = true;
  } finally {
    gerar.disabled = false; gerar.textContent = 'Criar'; barra.hidden = true;
    video.currentTime = a; video.play().catch(() => {});
  }
});

function mostra(blob, ext, m, info) {
  if (urlSaida) URL.revokeObjectURL(urlSaida);
  urlSaida = URL.createObjectURL(blob);
  const nome = m === 'video' ? `figurinha-com-som.${ext}` : `som-da-figurinha.${ext}`;
  arquivoSaida = new File([blob], nome, { type: blob.type });
  const sv = $('#saida-video'), sa = $('#saida-audio');
  sv.hidden = m !== 'video'; sa.hidden = m === 'video';
  (m === 'video' ? sv : sa).src = urlSaida;
  $('#passos-video').hidden = m !== 'video'; $('#passos-audio').hidden = m === 'video';
  $('#baixar').href = urlSaida; $('#baixar').download = nome;
  const kb = blob.size / 1024;
  $('#peso').textContent = `${info} · ${kb > 1024 ? (kb / 1024).toFixed(1).replace('.', ',') + ' MB' : Math.round(kb) + ' KB'}`
    + (ext === 'webm' ? ' · saiu em WebM: se o WhatsApp não achar o vídeo, abra esta página no Safari ou no Chrome atualizado.' : '');
  $('#compartilhar').hidden = !(navigator.canShare && navigator.canShare({ files: [arquivoSaida] }));
  resultado.hidden = false;
  resultado.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#compartilhar').addEventListener('click', () => navigator.share({ files: [arquivoSaida] }).catch(() => {}));

// ---------- entrada ----------
async function abre(fonte) {
  try {
    await carrega(fonte);
    avisa('');
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    console.error(e);
    avisa(e.message || 'Não deu para abrir esse arquivo.', true);
  }
}
async function escolhe(m) {
  avisa('Baixando o vídeo…');
  let blob;
  try { blob = await baixa(m.url); }
  catch (e) { console.error(e); return avisa('Não consegui baixar o vídeo desse post. Salve o vídeo no celular e use "Enviar um vídeo ou áudio do celular".', true); }
  await abre(blob);
}
form.addEventListener('submit', async ev => {
  ev.preventDefault();
  escolha.hidden = true; escolha.innerHTML = '';
  const id = idDoLink(link.value);
  if (!id) return avisa('Esse link não parece de um post do X. Ele tem que ter /status/ e um número.', true);
  $('#buscar').disabled = true;
  avisa('Procurando o vídeo do post…');
  try {
    const ms = await midias(id);
    if (!ms.length) return avisa('Esse post não tem vídeo.', true);
    if (ms.length === 1) return await escolhe(ms[0]);
    avisa('Esse post tem mais de um vídeo. Toque no que você quer:');
    ms.forEach((m, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('aria-label', 'Vídeo ' + (i + 1));
      b.style.backgroundImage = `url("${m.capa}")`;
      b.onclick = () => { escolha.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); escolhe(m); };
      escolha.append(b);
    });
    escolha.hidden = false;
  } catch (e) {
    console.error(e);
    avisa('Não consegui encontrar esse post. Ele pode ser privado ou ter sido apagado. Se tiver o vídeo salvo, use "Enviar um vídeo ou áudio do celular".', true);
  } finally { $('#buscar').disabled = false; }
});
$('#arquivo').addEventListener('change', e => {
  const f = e.target.files[0];
  if (!f) return;
  escolha.hidden = true; avisa('Abrindo o arquivo…');
  abre(f);
  e.target.value = '';
});
$('#nova').addEventListener('click', () => {
  resultado.hidden = true; editor.hidden = true; link.value = ''; avisa('');
  video.pause(); window.scrollTo({ top: 0, behavior: 'smooth' }); link.focus();
});

const p = new URLSearchParams(location.search).get('u');
if (p) { link.value = p; form.requestSubmit(); }
