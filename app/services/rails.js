/* ============================================================
   services/rails.js
   Fileiras da tela inicial (estilo serviços de streaming), montadas a
   partir do catálogo já filtrado pelo controle parental. Ordem:
     Continuar assistindo
     preferidas ("# preferida: Título | regex" do hesaplar.txt)
     Ficção científica, Documentários, Novidades em filmes / séries,
     Bem avaliados, Desenhos e animação
     demais fileiras ("# fileira: Título | regex", ex.: Cavaleiros do Zodíaco)
     Nacionais (filmes e séries brasileiros, fora das outras fileiras)

   Brasileiro: série sem país no servidor, então vale Brasil Paralelo,
   novela sem marca de país ([MEX], [TUR]...) ou elenco com 2+ nomes
   tipicamente brasileiros; filme pelo país do get_vod_info. Esse país só vem filme a filme, então os candidatos
   das fileiras são consultados aos poucos em segundo plano e o resultado
   fica guardado (Storage); quando chega algo novo, as fileiras são
   refeitas e a tela recebe 'rails:changed'.
   ============================================================ */
(function (App) {
    'use strict';

    var log = App.Logger.get('Rails');
    var LIMIT = 30;
    var memo = null;              /* Promise<Array<rail>> */
    var custom = [];              /* [{title, rx, top}] do hesaplar.txt */

    var K_ORIGIN = 'rails.origin';
    var origin = App.Storage.get(K_ORIGIN, {}) || {};   /* id do filme -> 1 brasileiro / 0 não */
    var checking = false;

    (function loadCustomFromFile() {
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', 'hesaplar.txt', true);
            xhr.onload = function () {
                var rx = /^\s*#\s*(fileira|preferida)\s*:\s*(.+?)\s*\|\s*(.+?)\s*$/gim, m;
                var t = xhr.responseText || '';
                while ((m = rx.exec(t))) {
                    try { custom.push({ title: m[2], rx: new RegExp(m[3], 'i'), top: m[1].toLowerCase() === 'preferida' }); }
                    catch (e) { log.warn('fileira com regex inválida:', m[3]); }
                }
                if (custom.length) { memo = null; App.Bus.emit('rails:changed'); }
            };
            xhr.send();
        } catch (e) { /* sem arquivo */ }
    })();

    /* "Nome [L] 4K [Hybrid] - 2023" -> "nome": une as versões do mesmo título */
    function baseName(name) {
        return String(name || '').toLowerCase()
            .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
            .replace(/\b(4k|uhd|fhd|hd|sd|legendado|dublado|leg|dub|hybrid)\b/g, ' ')
            .replace(/-\s*\d{4}\s*$/, ' ')
            .replace(/[^a-z0-9à-ú]+/g, ' ').trim();
    }

    /* Versão legendada ([L]) ou 4K só entra se não houver a dublada comum */
    function variantRank(name) {
        var n = String(name || '');
        return (/\[L\]|legendado/i.test(n) ? 2 : 0) + (/4K|UHD|Hybrid/i.test(n) ? 1 : 0);
    }

    function uniq(list, limit) {
        var at = {}, out = [];
        for (var i = 0; i < list.length; i++) {
            var k = list[i].type + '|' + baseName(list[i].name);
            /* mesma capa = mesmo título cadastrado com outro nome ("Star Wars_ Visions") */
            if (list[i].logo && at['img|' + list[i].logo] !== undefined) { continue; }
            if (at[k] !== undefined) {
                if (variantRank(list[i].name) < variantRank(out[at[k]].name)) { out[at[k]] = list[i]; }
                continue;
            }
            if (out.length >= (limit || LIMIT)) { continue; }
            at[k] = out.length;
            if (list[i].logo) { at['img|' + list[i].logo] = out.length; }
            out.push(list[i]);
        }
        return out;
    }

    /* Sobrenomes / prenomes comuns no Brasil e letras do português (ã õ ç ê ô) */
    var BR_NAME = /\b(silva|santos|oliveira|souza|sousa|pereira|costa|rodrigues|almeida|lima|carvalho|ferreira|gomes|ribeiro|martins|ara[uú]jo|barbosa|rocha|mell?o|moraes|morais|nascimento|andrade|cardoso|teixeira|correia|cavalcanti|vieira|monteiro|mendes|freitas|barros|pinto|azevedo|campos|fonseca|machado|nogueira|bezerra|medeiros|siqueira|prado|leite|duarte|pires|xavier|mascarenhas|malheiros|marcelo|f[aá]bio|fl[aá]vio|bruna|juliana|thiago|tiago|rodrigo|leandro|luana|d[eé]bora|let[ií]cia|fernanda|camila|caio|bruno|gustavo|rafael|luiz|jo[aã]o|vin[ií]cius|henrique|mariana|larissa|thais|ta[ií]s|giovanna|cau[aã]|murilo|danilo|diogo|renata|patr[ií]cia|cl[aá]udia|s[eé]rgio|m[aá]rcio|ot[aá]vio|ant[oô]nio|reynaldo|regina|dira|glória|tony ramos|lázaro|wagner|selton|deborah|tatá|ísis|grazi|cleo|marieta|lília|nathalia|tais|alessandra|manuela|marco pigossi|erika|jottap[eê])\b|[ãõçêô]/i;

    function castLooksBR(cast) {
        var names = String(cast || '').split(','), hits = 0, n = 0;
        for (var i = 0; i < names.length && n < 6; i++) {
            var c = names[i].trim();
            if (!c) { continue; }
            n++;
            if (BR_NAME.test(c)) { hits++; }
        }
        return n >= 2 && hits >= 2;
    }

    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function newest(a, b) { return num(b.added || b.lastModified) - num(a.added || a.lastModified); }

    function catIds(cats, rx) {
        var ids = {};
        for (var i = 0; i < (cats || []).length; i++) { if (rx.test(cats[i].name)) { ids[String(cats[i].id)] = true; } }
        return ids;
    }

    function continueRail() {
        var h = App.History.list().filter(function (x) {
            return (x.type === 'movie' || x.type === 'episode') && x.position > 30 &&
                   (!x.duration || x.position < x.duration * 0.95);
        });
        return { id: 'continue', title: 'Continuar assistindo', items: h.slice(0, LIMIT) };
    }

    /* ---------------- País dos filmes (em segundo plano) ---------------- */

    function checkOrigins(ids) {
        if (checking || !ids.length) { return; }
        checking = true;
        var queue = ids.slice(0, 300), found = 0, done = 0;
        log.info('verificando o país de', queue.length, 'filmes');
        function next() {
            var id = queue.shift();
            if (id === undefined) { return Promise.resolve(); }
            return App.Content.getMovieInfo({ id: id }).then(function (info) {
                var br = /bra[sz]il/i.test((info && info.country) || '') ? 1 : 0;
                origin[id] = br; found += br;
            }, function () { /* fica desconhecido; tenta de novo noutra abertura */ }).then(function () {
                if (++done % 40 === 0) { App.Storage.trySet(K_ORIGIN, origin); }
                return next();
            });
        }
        Promise.all([next(), next(), next()]).then(function () {
            checking = false;
            App.Storage.trySet(K_ORIGIN, origin);
            log.info('país verificado:', done, 'filmes,', found, 'brasileiros');
            if (found) { memo = null; App.Bus.emit('rails:changed'); }
        });
    }

    /* ---------------- Montagem ---------------- */

    function build() {
        var C = App.Content;
        var jobs = [
            C.supports('movies') ? C.getMovies(C.ALL_ID) : Promise.resolve([]),
            C.supports('series') ? C.getSeriesList(C.ALL_ID) : Promise.resolve([]),
            C.supports('movies') ? C.getMovieCategories() : Promise.resolve([]),
            C.supports('series') ? C.getSeriesCategories() : Promise.resolve([])
        ];
        return Promise.all(jobs.map(function (p) { return p.then(null, function () { return []; }); })).then(function (r) {
            var movies = r[0] || [], series = r[1] || [], mcats = r[2] || [], scats = r[3] || [];
            var t0 = Date.now();

            var mAnim = catIds(mcats, /anima/i), mScifi = catIds(mcats, /fic[cç][aã]o cient|sci-?fi/i),
                mFant = catIds(mcats, /fantasia/i), mDoc = catIds(mcats, /document/i),
                sDoc = catIds(scats, /document/i), sAnime = catIds(scats, /crunchyroll|funimation|anime/i),
                sBR = catIds(scats, /brasil paralelo/i), sNovela = catIds(scats, /^novelas$/i);

            var brSeries = {};
            for (var b = 0; b < series.length; b++) {
                var sx = series[b];
                if (sBR[sx.categoryId] || (sNovela[sx.categoryId] && !/\[[A-Z]{2,3}\]/.test(sx.name)) || castLooksBR(sx.cast)) {
                    brSeries[sx.id] = true;
                }
            }
            function isBR(x) { return x.type === 'series' ? !!brSeries[x.id] : origin[x.id] === 1; }
            /* lista filtrada (sem nacionais), ordenada, sem versões repetidas */
            function pick(list, test, sortFn, limit) {
                var out = [];
                for (var i = 0; i < list.length; i++) { if (!isBR(list[i]) && test(list[i])) { out.push(list[i]); } }
                if (sortFn) { out.sort(sortFn); }
                return uniq(out, limit);
            }
            function inCat(map) { return function (x) { return !!map[x.categoryId]; }; }
            function genre(rx) { return function (x) { return rx.test(x.genre || ''); }; }
            function mix(a, b, na, nb) { return uniq(a.slice(0, na).concat(b.slice(0, nb))); }
            function customRail(cf, i) {
                /* séries primeiro (a saga), depois os filmes do mais antigo ao mais novo */
                var s = pick(series, function (x) { return cf.rx.test(x.name); }, newest);
                var m = pick(movies, function (x) { return cf.rx.test(x.name); }, function (a, b) { return num(a.year) - num(b.year); });
                return { id: 'custom-' + i, title: cf.title, items: uniq(s.concat(m)) };
            }

            var rails = [], i;
            for (i = 0; i < custom.length; i++) { if (custom[i].top) { rails.push(customRail(custom[i], i)); } }
            rails.push({ id: 'scifi', title: 'Ficção científica e fantasia', items: mix(
                pick(movies, function (x) { return mScifi[x.categoryId] || mFant[x.categoryId]; }, newest),
                pick(series, genre(/sci-?fi|fic[cç][aã]o cient|fantasy|fantasia/i), newest), 18, 12) });
            rails.push({ id: 'docs', title: 'Documentários', items: mix(
                pick(movies, inCat(mDoc), newest),
                pick(series, function (x) { return sDoc[x.categoryId] || /document/i.test(x.genre); }, newest), 15, 15) });
            rails.push({ id: 'new-movies', title: 'Novidades em filmes', items: pick(movies, function () { return true; }, newest) });
            rails.push({ id: 'new-series', title: 'Novidades em séries', items: pick(series, function () { return true; }, newest) });
            /* Nota 7,5+ (notas 9,5+ costumam ser títulos com pouquíssimos votos) entre os adicionados recentemente */
            rails.push({ id: 'top', title: 'Bem avaliados', items: pick(movies.concat(series), function (x) {
                var n = num(x.rating); return n >= 7.5 && n < 9.5;
            }, newest) });
            rails.push({ id: 'kids', title: 'Desenhos e animação', items: mix(
                pick(series, function (x) { return /anima|kids|infantil/i.test(x.genre) || sAnime[x.categoryId]; }, newest),
                pick(movies, inCat(mAnim), newest), 15, 15) });
            for (i = 0; i < custom.length; i++) { if (!custom[i].top) { rails.push(customRail(custom[i], i)); } }

            var br = [];
            for (i = 0; i < movies.length; i++) { if (origin[movies[i].id] === 1) { br.push(movies[i]); } }
            for (i = 0; i < series.length; i++) { if (brSeries[series[i].id]) { br.push(series[i]); } }
            br.sort(newest);
            rails.push({ id: 'br', title: 'Nacionais', items: uniq(br) });

            /* filmes das fileiras ainda sem país conhecido -> verificar */
            var unknown = [], seen = {};
            for (i = 0; i < rails.length; i++) {
                for (var j = 0; j < rails[i].items.length; j++) {
                    var it = rails[i].items[j];
                    if (it.type === 'movie' && origin[it.id] === undefined && !seen[it.id]) { seen[it.id] = 1; unknown.push(it.id); }
                }
            }
            setTimeout(function () { checkOrigins(unknown); }, 4000);

            log.info('fileiras montadas em', (Date.now() - t0) + 'ms;', unknown.length, 'filmes sem país');
            return rails.filter(function (x) { return x.items.length; });
        });
    }

    /* Fileiras da última abertura (IndexedDB): na abertura seguinte a tela
       aparece com elas na hora, enquanto o catálogo novo é montado por trás;
       quando fica pronto, 'rails:changed' troca pelas novas. */
    var K_SNAP = 'rails.snap';
    var snapTried = false;

    function fresh() {
        var p = build();
        p.then(function (r) { App.BigStore.set(K_SNAP, r).then(null, function () { }); }, function () { });
        return p;
    }

    App.Rails = {
        /** @returns {Promise<Array<{id,title,items}>>} (Continuar assistindo vem sempre atualizado) */
        get: function () {
            if (!memo && !snapTried) {
                snapTried = true;
                var next = fresh();
                memo = App.BigStore.get(K_SNAP).then(function (snap) {
                    if (!snap || !snap.length) { return next; }
                    log.info('fileiras da última abertura;', 'montando as novas por trás');
                    next.then(function (r) { memo = Promise.resolve(r); App.Bus.emit('rails:changed'); }, function () { });
                    return snap;
                }, function () { return next; });
                memo.then(null, function () { memo = null; });
            } else if (!memo) {
                memo = fresh();
                memo.then(null, function () { memo = null; });
            }
            return memo.then(function (rails) {
                var cont = continueRail();
                return cont.items.length ? [cont].concat(rails) : rails.slice();
            });
        },
        invalidate: function () { memo = null; }
    };

    function forget() { memo = null; App.BigStore.remove(K_SNAP).then(null, function () { }); }
    App.Bus.on('parental:changed', forget);
    App.Bus.on('profile:change', forget);
})(window.App = window.App || {});
