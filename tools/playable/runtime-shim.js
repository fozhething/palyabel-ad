// Playable 单文件运行时垫片：让 Cocos web-mobile 从内嵌资源表读取脚本/资源，不产生任何外部请求
(function () {
  'use strict';

  var files = window.__AD_FILES__ || {};
  var modules = window.__AD_MODULES__ || {};
  var base = '';
  try {
    base = new URL('./', location.href).href;
  } catch (e) {
    base = '';
  }
  var rawCache = {};
  var dataUriCache = {};

  function has(map, key) {
    return !!key && Object.prototype.hasOwnProperty.call(map, key);
  }

  function resolveKey(url) {
    if (url == null) return null;
    var s = String(url);
    if (!s || s.indexOf('data:') === 0 || s.indexOf('blob:') === 0) return null;
    try {
      var abs = new URL(s, base).href.split('#')[0].split('?')[0];
      var b = base.split('#')[0].split('?')[0];
      if (b && abs.indexOf(b) === 0) return decodeURIComponent(abs.slice(b.length));
      var m = abs.match(/^[a-zA-Z]+:\/\/[^/]+\/(.*)$/);
      if (m) return decodeURIComponent(m[1]);
      return decodeURIComponent(abs);
    } catch (e) {
      return s.replace(/^\.\//, '').split('#')[0].split('?')[0];
    }
  }

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var len = bin.length;
    var out = new Uint8Array(len);
    for (var i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function utf8ToBytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var utf8 = unescape(encodeURIComponent(str));
    var out = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i++) out[i] = utf8.charCodeAt(i);
    return out;
  }

  function bytesToB64(bytes) {
    var s = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunk, bytes.length)));
    }
    return btoa(s);
  }

  function getRawBytes(key, entry) {
    if (rawCache[key]) return rawCache[key];
    var bytes = entry.k === 'b' ? b64ToBytes(entry.d) : utf8ToBytes(entry.d);
    rawCache[key] = bytes;
    return bytes;
  }

  function getText(key, entry) {
    if (entry.k === 't') return entry.d;
    if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(getRawBytes(key, entry));
    var bytes = getRawBytes(key, entry);
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  function mimeFor(key) {
    var ext = (String(key).split('.').pop() || '').toLowerCase();
    var table = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
      svg: 'image/svg+xml',
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      ogg: 'audio/ogg',
      m4a: 'audio/mp4',
      json: 'application/json',
      js: 'text/javascript',
      wasm: 'application/wasm',
    };
    return table[ext] || 'application/octet-stream';
  }

  function dataUriFor(key, entry) {
    if (dataUriCache[key]) return dataUriCache[key];
    var uri;
    if (entry.k === 'b') {
      uri = 'data:' + mimeFor(key) + ';base64,' + entry.d;
    } else {
      uri = 'data:' + mimeFor(key) + ';charset=utf-8;base64,' + bytesToB64(utf8ToBytes(entry.d));
    }
    dataUriCache[key] = uri;
    return uri;
  }

  function mapResourceUrl(url, kind) {
    var key = resolveKey(url);
    if (!key) return url;
    if (kind === 'script' && has(modules, key)) {
      return dataUriFor(key, { k: 't', d: modules[key] });
    }
    if (has(files, key)) {
      var entry = files[key];
      if (kind === 'script' && entry.k !== 't') return url;
      return dataUriFor(key, entry);
    }
    return url;
  }

  // ---------------------------------------------------------------------------
  // 1. SystemJS：内嵌模块直接 eval 后取回 System.register 结果
  // ---------------------------------------------------------------------------
  if (window.System && typeof System.instantiate === 'function') {
    var origInstantiate = System.instantiate;
    System.instantiate = function (url, parentUrl) {
      var key = resolveKey(url);
      if (has(modules, key)) {
        try {
          // eslint-disable-next-line no-eval
          (0, eval)(modules[key] + '\n//# sourceURL=' + url);
          return typeof this.getRegister === 'function' ? this.getRegister() : System.getRegister();
        } catch (e) {
          return Promise.reject(e);
        }
      }
      return origInstantiate.apply(this, arguments);
    };
  }

  // ---------------------------------------------------------------------------
  // 2. XMLHttpRequest：命中内嵌表时本地返回（json / arraybuffer / text / blob）
  // ---------------------------------------------------------------------------
  var XHRProto = XMLHttpRequest.prototype;
  var origOpen = XHRProto.open;
  var origSend = XHRProto.send;
  var origSetRequestHeader = XHRProto.setRequestHeader;
  var origOverrideMimeType = XHRProto.overrideMimeType;
  var origAbort = XHRProto.abort;

  XHRProto.open = function (method, url) {
    this.__adUrl = url;
    this.__adKey = resolveKey(url);
    this.__adEntry = has(files, this.__adKey) ? files[this.__adKey] : null;
    if (!this.__adEntry) return origOpen.apply(this, arguments);
  };
  XHRProto.setRequestHeader = function () {
    if (this.__adEntry) return;
    return origSetRequestHeader.apply(this, arguments);
  };
  XHRProto.overrideMimeType = function () {
    if (this.__adEntry) return;
    return origOverrideMimeType.apply(this, arguments);
  };
  XHRProto.abort = function () {
    if (this.__adEntry) return;
    return origAbort.apply(this, arguments);
  };
  XHRProto.send = function () {
    var xhr = this;
    var entry = this.__adEntry;
    if (!entry) return origSend.apply(this, arguments);
    var key = this.__adKey;
    setTimeout(function () {
      try {
        var bytes = getRawBytes(key, entry);
        var text = getText(key, entry);
        var rt = '';
        try {
          rt = xhr.responseType || '';
        } catch (e) {}
        var resp;
        if (rt === 'arraybuffer') {
          resp = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        } else if (rt === 'json') {
          resp = JSON.parse(text);
        } else if (rt === 'blob') {
          resp = new Blob([bytes], { type: mimeFor(key) });
        } else {
          resp = text;
        }
        function define(prop, value) {
          try {
            Object.defineProperty(xhr, prop, { configurable: true, get: function () { return value; } });
          } catch (e) {}
        }
        define('readyState', 4);
        define('status', 200);
        define('statusText', 'OK');
        define('response', resp);
        define('responseText', text);
        define('responseURL', xhr.__adUrl || '');
        var ev = {
          type: 'load',
          target: xhr,
          currentTarget: xhr,
          loaded: bytes.length,
          total: bytes.length,
          lengthComputable: true,
        };
        if (typeof xhr.onprogress === 'function') {
          try {
            xhr.onprogress(ev);
          } catch (e) {}
        }
        // 只触发一次 load：优先调用 onload 属性，没有时再 dispatchEvent（避免两次完成回调）
        if (typeof xhr.onload === 'function') {
          try {
            xhr.onload(ev);
          } catch (e) {
            console.error(e);
          }
        } else {
          try {
            xhr.dispatchEvent(new Event('load'));
          } catch (e) {}
        }
      } catch (e) {
        if (typeof xhr.onerror === 'function') xhr.onerror(e);
        else {
          try {
            xhr.dispatchEvent(new Event('error'));
          } catch (e2) {}
        }
      }
    }, 0);
  };

  // ---------------------------------------------------------------------------
  // 3. DOM 元素（script / img / audio / video）src 改写为 data URI
  // ---------------------------------------------------------------------------
  function patchSrc(el, kind) {
    var proto =
      kind === 'script'
        ? window.HTMLScriptElement && HTMLScriptElement.prototype
        : kind === 'img'
          ? window.HTMLImageElement && HTMLImageElement.prototype
          : window.HTMLMediaElement && HTMLMediaElement.prototype;
    if (!proto) return;
    var desc = Object.getOwnPropertyDescriptor(proto, 'src');
    if (!desc || !desc.set) return;
    try {
      Object.defineProperty(el, 'src', {
        configurable: true,
        enumerable: true,
        get: function () {
          return desc.get.call(el);
        },
        set: function (v) {
          desc.set.call(el, mapResourceUrl(v, kind));
        },
      });
    } catch (e) {}
  }

  if (document && typeof document.createElement === 'function') {
    var origCreateElement = document.createElement.bind(document);
    document.createElement = function (tag, options) {
      var el = origCreateElement(tag, options);
      var lower = String(tag).toLowerCase();
      if (lower === 'script') patchSrc(el, 'script');
      else if (lower === 'img') patchSrc(el, 'img');
      else if (lower === 'audio' || lower === 'video') patchSrc(el, 'media');
      return el;
    };
  }

  if (window.Image) {
    var NativeImage = window.Image;
    function PatchedImage(w, h) {
      var img = arguments.length === 0 ? new NativeImage() : arguments.length === 1 ? new NativeImage(w) : new NativeImage(w, h);
      patchSrc(img, 'img');
      return img;
    }
    PatchedImage.prototype = NativeImage.prototype;
    try {
      window.Image = PatchedImage;
    } catch (e) {}
  }

  if (window.Audio) {
    var NativeAudio = window.Audio;
    function PatchedAudio(src) {
      var audio = arguments.length === 0 ? new NativeAudio() : new NativeAudio(src);
      patchSrc(audio, 'media');
      return audio;
    }
    PatchedAudio.prototype = NativeAudio.prototype;
    try {
      window.Audio = PatchedAudio;
    } catch (e) {}
  }

  // ---------------------------------------------------------------------------
  // 4. fetch：命中内嵌表时本地返回 Response
  // ---------------------------------------------------------------------------
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : input && input.url;
      var key = resolveKey(url);
      if (has(files, key)) {
        var entry = files[key];
        var body = entry.k === 't' ? entry.d : getRawBytes(key, entry);
        return Promise.resolve(
          new Response(body, {
            status: 200,
            headers: { 'Content-Type': mimeFor(key) },
          })
        );
      }
      return origFetch(input, init);
    };
  }
})();
