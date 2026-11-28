/* ============================================================
   views/home.js
   Tela inicial no estilo dos serviços de streaming:
     - menu de texto no topo (Início, TV ao vivo, Agenda, Filmes...);
     - destaque grande com a imagem de fundo do item selecionado;
     - fileiras horizontais: Na agenda (ao vivo / próximos), Continuar
       assistindo e as de services/rails.js (Novidades, Zodíaco...).
   A navegação é própria (linha/coluna), não a geométrica do App.Nav:
   CIMA/BAIXO troca de fileira, ESQ/DIR anda na fileira, OK abre,
   VERDE favorita, RETURN volta ao menu. Com o foco no menu, o destaque
   alterna entre alguns títulos com imagem de fundo.
   ============================================================ */
(function (App) {
    'use strict';

    var U = App.Utils;
    var KEY = App.Keys.KEY;
    var Icons = App.UI.Icons;
    var log = App.Logger.get('Home');

    App.Views = App.Views || {};

    var TABS = [
        { id: 'home', label: 'Início', icon: 'home' },
        { id: 'live', label: 'TV ao vivo', icon: 'tv', view: 'live' },
        { id: 'jogos', label: 'Agenda', icon: 'trophy', view: 'jogos' },
        { id: 'movies', label: 'Filmes', icon: 'film', view: 'movies' },
        { id: 'series', label: 'Séries', icon: 'series', view: 'series' },
        { id: 'favorites', label: 'Favoritos', icon: 'star', view: 'favorites' },
        { id: 'search', label: 'Buscar', icon: 'search', view: 'search', iconOnly: true },
        { id: 'settings', label: 'Ajustes', icon: 'settings', view: 'settings', iconOnly: true }
    ];

    /* Capas menores do TMDB carregam bem mais rápido na TV */
    function tmdb(url, size) {
        return String(url || '').replace(/(image\.tmdb\.org\/t\/p\/)[^\/]+\//, '$1' + size + '/');
    }

    function cleanName(n) {
        return String(n || '').replace(/\s*\[[^\]]*\]\s*/g, ' ').replace(/\s*(-\s*\d{4}|\(\d{4}\))\s*$/, '').trim();
    }

    App.Views.home = function () {
        var root, bgImg, heroEl, navEl, railsEl, clockEl;
        var tabEls = [];
        var rails = [];               /* [{id, title, kind, items, el, rowEl, cards[]}] */
        var row = -1;                 /* -1 = menu do topo */
        var tab = 0;
        var cols = {};                /* rail.id -> coluna selecionada */
        var timers = { clock: null, agenda: null, hero: null, rotate: null, bg: null };
        var shownItem = null;         /* item já desenhado no destaque */
        var railTops = null;          /* offsetTop de cada fileira (medido uma vez) */
        var perf = [];                /* tempo tecla -> tela, para o log */
        var agendaItems = [];
        var destroyed = false;
        var infoCache = {};           /* filme -> detalhes (sinopse, fundo) */
        var featuredList = [], featuredAt = 0;

        /* ---------------- Topo ---------------- */

        function buildNav() {
            navEl = U.el('div', 'hm__nav');
            var brand = U.el('div', 'topbar__brand hm__brand');
            var mark = U.el('div', 'logo-mark');
            mark.appendChild(U.el('span', 'logo-mark__play'));
            App.UI.Brand.mark(mark);
            brand.appendChild(mark);
            var word = U.el('span');
            App.UI.Brand.word(word);
            brand.appendChild(word);
            navEl.appendChild(brand);

            var tabs = U.el('div', 'hm__tabs');
            tabEls = [];
            for (var i = 0; i < TABS.length; i++) {
                var t = TABS[i];
                var el = U.el('div', 'hm__tab' + (t.iconOnly ? ' hm__tab--icon' : '') + (i === 0 ? ' is-current' : ''));
                el.appendChild(Icons.el(t.icon));
                if (!t.iconOnly) { el.appendChild(U.el('span', '', t.label)); }
                tabs.appendChild(el);
                tabEls.push(el);
            }
            navEl.appendChild(tabs);
            navEl.appendChild(U.el('div', 'topbar__spacer'));
            clockEl = U.el('div', 'hm__clock', '--:--');
            navEl.appendChild(clockEl);
            return navEl;
        }

        function tickClock() { if (clockEl) { clockEl.textContent = U.hhmm(new Date()); } }

        /* ---------------- Destaque ---------------- */

        /* O fundo só troca depois de 300 ms parado no item: rolando rápido,
           a TV não baixa nem decodifica imagens de 1280 px à toa. */
        function setBg(url) {
            if (!bgImg) { return; }
            if (timers.bg) { clearTimeout(timers.bg); timers.bg = null; }
            if (!url) { bgImg.classList.remove('is-shown'); bgImg.__url = ''; return; }
            if (bgImg.__url === url) { return; }
            timers.bg = setTimeout(function () {
                timers.bg = null;
                bgImg.__url = url;
                App.UI.ImageLoader.load(bgImg.parentNode, url, function (img) {
                    if (bgImg.__url !== url) { return; }
                    bgImg.src = img.src;
                    bgImg.classList.add('is-shown');
                });
            }, 300);
        }

        function hero(kicker, title, meta, text, bg) {
            U.empty(heroEl);
            if (kicker) { heroEl.appendChild(U.el('div', 'hm__kicker', kicker)); }
            heroEl.appendChild(U.el('div', 'hm__title', title || ''));
            if (meta) { heroEl.appendChild(U.el('div', 'hm__meta', meta)); }
            if (text) { heroEl.appendChild(U.el('div', 'hm__plot', text)); }
            setBg(bg);
        }

        function heroKeys(fav) {
            var k = U.el('div', 'hm__keys');
            k.innerHTML = '<span class="hint"><span class="hint__key">OK</span> Assistir</span>' +
                '<span class="hint"><span class="hint__key hint__key--green">VERDE</span> ' +
                (fav ? 'Tirar dos favoritos' : 'Favoritar') + '</span>';
            heroEl.appendChild(k);
        }

        function metaOf(it) {
            var parts = [];
            parts.push(it.type === 'series' ? 'Série' : (it.type === 'episode' ? 'Episódio' : 'Filme'));
            var y = it.year || (String(it.releaseDate || '').slice(0, 4));
            if (y) { parts.push(y); }
            var r = parseFloat(it.rating);
            if (r > 0) { parts.push('★ ' + r.toFixed(1).replace('.', ',')); }
            return parts.join('   ·   ');
        }

        function showItem(it, railTitle, noKeys) {
            if (shownItem === it) { return; }
            shownItem = it;
            var bg = it.backdrop ? tmdb(it.backdrop, 'w1280') : '';
            var text = it.plot || '';
            hero(railTitle, cleanName(it.seriesName || it.name), metaOf(it), U.truncate(text, 260), bg);
            if (!noKeys && (it.type === 'movie' || it.type === 'series')) { heroKeys(App.Favorites.has(it)); }
            if (timers.hero) { clearTimeout(timers.hero); }
            /* Filme: busca sinopse e fundo depois de um instante parado nele */
            if (it.type === 'movie' && (!text || !bg)) {
                timers.hero = setTimeout(function () {
                    var key = it.key;
                    var p = infoCache[key] || (infoCache[key] = App.Content.getMovieInfo(it));
                    p.then(function (info) {
                        if (destroyed || current() !== it || !info) { return; }
                        if (info.plot) {
                            var pl = heroEl.querySelector('.hm__plot') ||
                                     heroEl.insertBefore(U.el('div', 'hm__plot'), heroEl.querySelector('.hm__keys'));
                            pl.textContent = U.truncate(info.plot, 260);
                        }
                        if (info.backdrop) { setBg(tmdb(info.backdrop, 'w1280')); }
                    }, function () { });
                }, 600);
            }
        }

        function showAgenda(j) {
            if (shownItem === j) { return; }
            shownItem = j;
            var t = j.kind === 'f1' ? (j.time1.replace(/^F1 · /, 'Fórmula 1 · ') + ' — ' + j.time2) : (j.time1 + ' x ' + j.time2);
            var meta = (j.status.live ? '● ' + j.status.text : j.horario) + '   ·   ' + (j.kind === 'f1' ? j.competicao : j.competicao);
            hero('Na agenda', t + (j.placar ? '   ' + j.placar : ''), meta, 'Assista em ' + j.channel.name, '');
        }

        function showFeatured() {
            if (!featuredList.length) { shownItem = null; }
            if (featuredList.length) { showItem(featuredList[featuredAt % featuredList.length], 'Em destaque', true); return; }
            var names = App.UI.Brand.names();
            hero(U.longDate(new Date()), App.UI.Brand.greeting(), names, 'O que vamos assistir hoje?', '');
        }

        /* ---------------- Fileiras ---------------- */

        function posterCard(it) {
            var c = U.el('div', 'pcard');
            var img = U.el('div', 'pcard__img');
            img.appendChild(U.el('span', 'pcard__fallback', cleanName(it.seriesName || it.name)));
            c.appendChild(img);
            if (it.position && it.duration) {
                var bar = U.el('div', 'pcard__progress');
                var fill = U.el('i');
                fill.style.width = Math.min(100, Math.round(it.position * 100 / it.duration)) + '%';
                bar.appendChild(fill);
                c.appendChild(bar);
            }
            if (App.Favorites.has(it)) { c.appendChild(U.el('span', 'pcard__fav', '★')); }
            c.__img = img;
            c.__url = tmdb(it.logo, 'w342');
            return c;
        }

        function agendaCard(j) {
            var c = U.el('div', 'acard' + (j.status.live ? ' acard--live' : ''));
            var top = U.el('div', 'acard__top');
            top.appendChild(U.el('span', j.status.live ? 'acard__live' : 'acard__time', j.status.live ? '● ' + j.status.text : j.horario));
            top.appendChild(U.el('span', 'acard__comp', j.kind === 'f1' ? 'Fórmula 1' : j.competicao));
            c.appendChild(top);
            c.appendChild(U.el('div', 'acard__title', j.kind === 'f1' ? (j.time1.replace(/^F1 · /, '') + ' · ' + j.time2)
                                                                     : (j.time1 + ' x ' + j.time2 + (j.placar ? '  ' + j.placar : ''))));
            var ch = U.el('div', 'acard__ch');
            ch.appendChild(Icons.el('play'));
            ch.appendChild(U.el('span', '', j.channel.name));
            c.appendChild(ch);
            return c;
        }

        function renderRail(r) {
            r.el = U.el('div', 'rail rail--' + r.kind);
            var head = U.el('div', 'rail__title', r.title);
            r.countEl = U.el('span', 'rail__count', '');
            head.appendChild(r.countEl);
            r.el.appendChild(head);
            var vp = U.el('div', 'rail__viewport');
            r.rowEl = U.el('div', 'rail__row');
            r.cards = [];
            for (var i = 0; i < r.items.length; i++) {
                var c = r.kind === 'agenda' ? agendaCard(r.items[i]) : posterCard(r.items[i]);
                r.rowEl.appendChild(c);
                r.cards.push(c);
            }
            vp.appendChild(r.rowEl);
            r.el.appendChild(vp);
            return r.el;
        }

        function setRails(list) {
            /* mantém a fileira/coluna selecionadas pelo id */
            var curId = row >= 0 && rails[row] ? rails[row].id : null;
            /* reaproveita as fileiras que não mudaram (sem piscar nem recarregar capas) */
            var old = {};
            for (var o = 0; o < rails.length; o++) { old[rails[o].id + '#' + rails[o].sig] = rails[o]; }
            rails = list;
            U.empty(railsEl);
            for (var i = 0; i < rails.length; i++) {
                var r = rails[i];
                r.sig = sigOf(r);
                var prev = old[r.id + '#' + r.sig];
                if (prev && prev.el) { r.el = prev.el; r.rowEl = prev.rowEl; r.cards = prev.cards; r.countEl = prev.countEl; }
                railsEl.appendChild(r.el || renderRail(r));
                r.painted = null;             /* força desenhar o estado desta fileira */
            }
            railTops = null;
            shownItem = null;
            if (curId) {
                row = -1;
                for (var k = 0; k < rails.length; k++) { if (rails[k].id === curId) { row = k; } }
                if (row === -1 && rails.length) { row = 0; }
            }
            paint();
        }

        function sigOf(r) {
            var s = r.items.length + ':';
            for (var i = 0; i < r.items.length; i++) {
                var it = r.items[i];
                s += (it.key || it.name) + (it.status ? it.status.text + (it.placar || '') : '') +
                     (it.position ? Math.round(it.position / 60) : '') + (App.Favorites.has(it) ? '*' : '') + '|';
            }
            return U.hash(s);
        }

        function railsFrom(contentRails) {
            var out = [];
            if (agendaItems.length) { out.push({ id: 'agenda', title: 'Na agenda', kind: 'agenda', items: agendaItems }); }
            for (var i = 0; i < contentRails.length; i++) {
                out.push({ id: contentRails[i].id, title: contentRails[i].title, kind: 'poster', items: contentRails[i].items });
            }
            return out;
        }

        var lastContent = [];
        function rebuild() { setRails(railsFrom(lastContent)); }

        function loadContent() {
            App.Rails.get().then(function (cr) {
                if (destroyed) { return; }
                lastContent = cr;
                /* destaque: até 2 títulos com fundo de cada uma das primeiras fileiras */
                featuredList = [];
                for (var i = 0; i < cr.length && featuredList.length < 8; i++) {
                    if (cr[i].id === 'continue' || cr[i].id === 'br') { continue; }
                    for (var j = 0, n = 0; j < cr[i].items.length && n < 2; j++) {
                        if (cr[i].items[j].backdrop) { featuredList.push(cr[i].items[j]); n++; }
                    }
                }
                rebuild();
                if (row < 0) { showFeatured(); }
            }, function () { });
        }

        /* ---------------- Agenda ---------------- */

        function pickAgenda(f1, fut) {
            var all = f1.concat(fut).filter(function (j) { return !j.status.done && j.channel; });
            var live = all.filter(function (j) { return j.status.live; });
            var next = all.filter(function (j) { return !j.status.live; });
            next.sort(function (a, b) {
                var ta = a.when ? a.when.getTime() : 0, tb = b.when ? b.when.getTime() : 0;
                if (ta && tb) { return ta - tb; }
                if (!!ta !== !!tb) { return ta ? 1 : -1; }   /* jogos de hoje antes da F1 de outro dia */
                return String(a.horario).localeCompare(String(b.horario));
            });
            next = next.filter(function (j) { return j.region === 'europe'; })
                .concat(next.filter(function (j) { return j.region !== 'europe'; }));
            return live.concat(next).slice(0, 8);
        }

        function loadAgenda(force) {
            if (!App.Jogos) { return; }
            var pFut = App.Jogos.isConfigured()
                ? App.Jogos.list(force).then(function (g) { return App.Jogos.resolve(g); }, function () { return []; })
                : Promise.resolve([]);
            var pF1 = App.Jogos.f1(force).then(function (g) { return App.Jogos.resolve(g); }, function () { return []; });
            Promise.all([pF1, pFut]).then(function (r) {
                if (destroyed) { return; }
                agendaItems = pickAgenda(r[0], r[1]);
                rebuild();
            }, function () { });
        }

        function autoAgenda(on) {
            if (timers.agenda) { clearInterval(timers.agenda); timers.agenda = null; }
            if (on) { timers.agenda = setInterval(function () { loadAgenda(true); }, 60 * 1000); }
        }

        /* ---------------- Seleção / desenho ---------------- */

        function current() {
            if (row < 0 || !rails[row]) { return null; }
            return rails[row].items[cols[rails[row].id] || 0];
        }

        function loadImages() {
            for (var r = Math.max(0, row - 1); r < Math.min(rails.length, row + 3); r++) {
                var rl = rails[r];
                if (rl.kind !== 'poster') { continue; }
                var c0 = cols[rl.id] || 0;
                for (var i = Math.max(0, c0 - 2); i < Math.min(rl.cards.length, c0 + 10); i++) {
                    (function (card) {
                        if (card.__loaded || !card.__url) { return; }
                        card.__loaded = true;
                        App.UI.ImageLoader.load(card.__img, card.__url, function (img) {
                            U.empty(card.__img);
                            card.__img.appendChild(img);
                        });
                    })(rl.cards[i]);
                }
            }
        }

        function paint() {
            for (var t = 0; t < tabEls.length; t++) { tabEls[t].classList.toggle('is-focused', row < 0 && t === tab); }
            root.classList.toggle('is-browsing', row >= 0);

            /* Só mexe no que mudou: a fileira que perdeu e a que ganhou o foco.
               Posições vêm de medidas feitas uma vez (sem forçar layout a cada tecla). */
            for (var r = 0; r < rails.length; r++) {
                var rl = rails[r];
                var c = Math.min(cols[rl.id] || 0, rl.cards.length - 1);
                cols[rl.id] = c;
                var active = r === row;
                var state = (active ? 'A' : 'i') + c;
                if (rl.painted === state) { continue; }
                rl.el.classList.toggle('is-active', active);
                if (rl.countEl) { rl.countEl.textContent = active ? (c + 1) + ' de ' + rl.items.length : ''; }
                if (rl.focusEl) { rl.focusEl.classList.remove('is-focused'); rl.focusEl = null; }
                if (active && rl.cards[c]) { rl.focusEl = rl.cards[c]; rl.focusEl.classList.add('is-focused'); }
                if (rl.step === undefined) {
                    rl.step = rl.cards.length > 1 ? rl.cards[1].offsetLeft - rl.cards[0].offsetLeft : 0;
                }
                /* a selecionada fica perto da esquerda (com uma de folga) */
                rl.rowEl.style.transform = 'translateX(' + (-Math.max(0, c - 1) * rl.step) + 'px)';
                rl.painted = state;
            }
            /* fileira ativa sobe até o topo da área de fileiras */
            if (!railTops) {
                railTops = [];
                for (var q = 0; q < rails.length; q++) { railTops.push(rails[q].el.offsetTop); }
            }
            var y = row > 0 && railTops[row] !== undefined ? railTops[row] : 0;
            railsEl.style.transform = 'translateY(' + (-y) + 'px)';

            var it = current();
            rotate(!it);
            if (!it) { showFeatured(); }
            else if (rails[row].kind === 'agenda') { showAgenda(it); }
            else { showItem(it, rails[row].title); }
            loadImages();
        }

        function rotate(on) {
            if (!on) { if (timers.rotate) { clearInterval(timers.rotate); timers.rotate = null; } return; }
            if (timers.rotate) { return; }
            timers.rotate = setInterval(function () {
                if (row >= 0 || featuredList.length < 2) { return; }
                featuredAt = (featuredAt + 1) % featuredList.length;
                showFeatured();
            }, 9000);
        }

        function toggleFav() {
            var it = current();
            if (!it || (it.type !== 'movie' && it.type !== 'series')) { return; }
            var on = App.Favorites.toggle(it);
            App.UI.Toast.info(on ? '★ Adicionado aos favoritos' : 'Removido dos favoritos');
            rebuild();
        }

        function openCurrent() {
            if (row < 0) {
                var t = TABS[tab];
                if (t.view) { App.Router.go(t.view); }
                else if (rails.length) { row = 0; paint(); }
                return;
            }
            var rl = rails[row], idx = cols[rl.id] || 0, it = rl.items[idx];
            if (!it) { return; }
            if (rl.kind === 'agenda') {
                var ctx = it.channels || [], at = 0;
                for (var i = 0; i < ctx.length; i++) { if (ctx[i].key === it.channel.key) { at = i; break; } }
                App.Router.go('player', { item: it.channel, context: { items: ctx, index: at } });
                return;
            }
            if (it.type === 'episode' && it.seriesId) {
                /* episódio do "Continuar assistindo": toca de onde parou */
                App.Actions.open(it, { items: [it], index: 0 });
                return;
            }
            App.Actions.open(it, { items: rl.items.filter(function (x) { return x.type === it.type; }), index: 0 });
        }

        /* Mede tecla -> tela desenhada; a cada 20 teclas manda mediana/pior para o log */
        function measure() {
            if (!window.requestAnimationFrame) { return; }
            var t0 = Date.now();
            requestAnimationFrame(function () {
                requestAnimationFrame(function () {
                    perf.push(Date.now() - t0);
                    if (perf.length >= 20) {
                        perf.sort(function (a, b) { return a - b; });
                        log.info('navegação: mediana ' + perf[perf.length >> 1] + ' ms, pior ' + perf[perf.length - 1] + ' ms');
                        perf = [];
                    }
                });
            });
        }

        function move(code) {
            measure();
            if (code === KEY.UP) {
                if (row >= 0) { row--; paint(); }
                return true;
            }
            if (code === KEY.DOWN) {
                if (row < rails.length - 1) { row++; paint(); }
                return true;
            }
            var d = code === KEY.LEFT ? -1 : 1;
            if (row < 0) {
                tab = U.clamp(tab + d, 0, TABS.length - 1);
            } else {
                var rl = rails[row];
                cols[rl.id] = U.clamp((cols[rl.id] || 0) + d, 0, rl.items.length - 1);
            }
            paint();
            return true;
        }

        /* ---------------- Ciclo de vida ---------------- */

        var onHist = function () { loadContent(); };
        var onRails = function () { if (!destroyed) { loadContent(); } };

        return {
            id: 'home',
            title: 'Início',

            mount: function (container) {
                root = container;
                root.classList.add('hm');
                destroyed = false;

                var bg = U.el('div', 'hm__bg');
                bgImg = U.el('img', 'hm__bg-img');
                bg.appendChild(bgImg);
                root.appendChild(bg);
                root.appendChild(U.el('div', 'hm__shade'));

                root.appendChild(buildNav());
                heroEl = U.el('div', 'hm__hero');
                root.appendChild(heroEl);
                var area = U.el('div', 'hm__rails');
                railsEl = U.el('div', 'hm__rails-inner');
                area.appendChild(railsEl);
                root.appendChild(area);

                showFeatured();
                paint();
                tickClock();
                timers.clock = setInterval(tickClock, 20000);

                loadAgenda(false);
                autoAgenda(true);
                loadContent();

                App.Bus.on('history:change', onHist);
                App.Bus.on('parental:changed', onHist);
                App.Bus.on('rails:changed', onRails);
            },

            onPause: function () { autoAgenda(false); rotate(false); },

            onResume: function () {
                tickClock();
                loadAgenda(false);
                autoAgenda(true);
                loadContent();
            },

            onKey: function (code) {
                if (code === KEY.UP || code === KEY.DOWN || code === KEY.LEFT || code === KEY.RIGHT) { return move(code); }
                if (code === KEY.ENTER) { openCurrent(); return true; }
                if (code === KEY.GREEN) { toggleFav(); return true; }
                if (code === KEY.RED) {
                    App.UI.Loading.show('Atualizando lista...', { delay: 0 });
                    App.Content.refresh(function (t) { App.UI.Loading.setProgress(t); })
                        .then(function () {
                            App.UI.Loading.hide(true);
                            App.UI.Toast.success('Conteúdo atualizado');
                            App.Rails.invalidate();
                            loadContent();
                            loadAgenda(true);
                        }, function (err) {
                            App.UI.Loading.hide(true);
                            App.UI.Toast.fromError(err, 'Falha ao atualizar:');
                        });
                    return true;
                }
                if (code === KEY.YELLOW || code === KEY.SEARCH) { App.Router.go('search'); return true; }
                return false;
            },

            /* Nas fileiras, RETURN volta ao menu; no menu, o Router pergunta se quer sair */
            onBack: function () {
                if (row >= 0) { row = -1; paint(); return true; }
                return false;
            },

            unmount: function () {
                destroyed = true;
                if (timers.clock) { clearInterval(timers.clock); }
                if (timers.hero) { clearTimeout(timers.hero); }
                if (timers.bg) { clearTimeout(timers.bg); }
                autoAgenda(false);
                rotate(false);
                App.Bus.off('history:change', onHist);
                App.Bus.off('parental:changed', onHist);
                App.Bus.off('rails:changed', onRails);
                App.UI.ImageLoader.flush();
                root.classList.remove('hm', 'is-browsing');
                rails = [];
            }
        };
    };
})(window.App = window.App || {});
