/* ============================================================
   js/core/logger.js
   TV'de console cikisini Tizen Studio "Log" sekmesinden veya
   sdb dlog uzerinden izleyebilirsiniz. Uretimde LEVEL='warn'
   yaparak gereksiz string birlestirme maliyetini sifirlayin.
   ============================================================ */
(function (App) {
    'use strict';

    var LEVELS = { debug: 10, info: 20, warn: 30, error: 40, none: 100 };
    var current = LEVELS.debug;
    var buffer = [];              /* Ayarlar > Tani ekraninda gosterilir */
    var MAX_BUFFER = 200;

    function write(level, tag, args) {
        if (LEVELS[level] < current) { return; }
        var parts = ['[' + tag + ']'];
        for (var i = 0; i < args.length; i++) {
            var a = args[i];
            if (a && typeof a === 'object') {
                try { parts.push(JSON.stringify(a)); } catch (e) { parts.push(String(a)); }
            } else {
                parts.push(String(a));
            }
        }
        var line = parts.join(' ');

        buffer.push({ t: Date.now(), level: level, line: line });
        if (buffer.length > MAX_BUFFER) { buffer.shift(); }

        if (remote.url || remote.pending) { remote.queue.push(level.toUpperCase() + ' ' + line); }

        try {
            if (level === 'error' && console.error) { console.error(line); }
            else if (level === 'warn' && console.warn) { console.warn(line); }
            else if (console.log) { console.log(line); }
        } catch (e) { /* TV'de console bazen yok */ }
    }

    /* Envio opcional para o PC (tools/tvserver.py), ligado pela linha
       "# log: http://IP_DO_PC:8766/log" do hesaplar.txt. Sem a linha,
       nada sai da TV. */
    var remote = { url: '', pending: true, queue: [] };
    function flushRemote() {
        if (!remote.url || !remote.queue.length) { return; }
        var body = remote.queue.join('\n');
        remote.queue.length = 0;
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('POST', remote.url, true);
            xhr.setRequestHeader('Content-Type', 'text/plain');
            xhr.send(body);
        } catch (e) { /* PC fora: ignora */ }
    }
    (function loadRemote() {
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', 'hesaplar.txt', true);
            xhr.onloadend = function () {
                var m = /^\s*#\s*log\s*[:|]\s*(\S+)/im.exec(xhr.responseText || '');
                remote.pending = false;
                if (m) { remote.url = m[1]; setInterval(flushRemote, 1000); flushRemote(); }
                else { remote.queue.length = 0; }
            };
            xhr.send();
        } catch (e) { remote.pending = false; remote.queue.length = 0; }
    })();

    function make(tag) {
        return {
            debug: function () { write('debug', tag, arguments); },
            info:  function () { write('info',  tag, arguments); },
            warn:  function () { write('warn',  tag, arguments); },
            error: function () { write('error', tag, arguments); }
        };
    }

    App.Logger = {
        get: make,
        setLevel: function (name) { if (LEVELS[name] !== undefined) { current = LEVELS[name]; } },
        getLevel: function () {
            for (var k in LEVELS) {
                if (LEVELS[k] === current) { return k; }
            }
            return 'debug';
        },
        dump: function () { return buffer.slice(); },
        clear: function () { buffer.length = 0; }
    };
})(window.App = window.App || {});
