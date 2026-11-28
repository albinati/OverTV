/* ============================================================
   js/core/parental.js
   Controle parental: oculta categorias/itens adultos e libera com PIN.

   - Ajuste 'adultHidden' (padrão: true) e 'adultPinHash' em Settings.
   - A liberação por PIN vale só até o app fechar (memória).
   - O PIN vem da linha "# pin: 1234" do hesaplar.txt (fora do repositório).
     Sem PIN, nada libera o conteúdo: a TV não deixa criar um PIN do zero,
     senão quem chegasse primeiro criaria o próprio e veria tudo.
   - Favoritos e Recentes também passam pelo filtro (filterSaved).
   - O filtro é aplicado em services/content.js, logo vale para
     TV ao vivo, Filmes, Séries e Busca, em contas Xtream e listas M3U.
   ============================================================ */
(function (App) {
    'use strict';

    var log = App.Logger.get('Parental');
    var RX = /\b(adult\w*|xxx|porn\w*|er[oó]tic\w*|onlyfans|privacy|brasileirinhas|sexy?|hentai)\b|\+ ?18|18 ?\+/i;

    var unlocked = false;          /* liberado nesta sessão */
    var K_IDS = 'parental.adultCats';
    /* type -> { categoryId: true }; persistido para que Favoritos/Recentes
       filtrem certo já na abertura, antes de qualquer lista carregar */
    var ids = App.Storage.get(K_IDS, {}) || {};
    var filePin = '';              /* hash do PIN do hesaplar.txt */

    function hash(s) {
        /* djb2 com sal fixo: suficiente para um PIN de TV */
        var h = 5381, str = 'overtv|' + s;
        for (var i = 0; i < str.length; i++) { h = ((h << 5) + h + str.charCodeAt(i)) | 0; }
        return 'h' + (h >>> 0).toString(16);
    }

    function isAdultName(name) { return RX.test(String(name || '')); }

    (function loadPinFromFile() {
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', 'hesaplar.txt', true);
            xhr.onload = function () {
                var m = /^\s*#\s*pin\s*[:|]\s*(\d{4})\s*$/im.exec(xhr.responseText || '');
                if (m) { filePin = hash(m[1]); log.info('PIN definido pelo hesaplar.txt'); }
            };
            xhr.send();
        } catch (e) { /* sem arquivo */ }
    })();

    function pinHash() { return filePin || App.Settings.get('adultPinHash') || ''; }

    function isHidden() {
        return App.Settings.get('adultHidden') !== false && !unlocked;
    }

    function hasPin() { return !!pinHash(); }

    function askNewPin() {
        return App.UI.Pin.ask('Crie um PIN de 4 dígitos', 'Ele será pedido para mostrar conteúdo adulto.')
            .then(function (p1) {
                if (!p1) { return null; }
                return App.UI.Pin.ask('Repita o PIN', '').then(function (p2) {
                    if (!p2) { return null; }
                    if (p1 !== p2) {
                        App.UI.Toast.error('Os PINs não conferem.');
                        return null;
                    }
                    App.Settings.set('adultPinHash', hash(p1));
                    App.UI.Toast.success('PIN definido.');
                    return p1;
                });
            });
    }

    function verifyPin(title) {
        if (!hasPin()) {
            return App.UI.Modal.alert('PIN não configurado',
                'O conteúdo adulto só abre com o PIN, e nenhum PIN foi definido.\n' +
                'Ele é configurado na instalação do app (linha "# pin:" do hesaplar.txt).')
                .then(function () { return false; });
        }
        return App.UI.Pin.ask(title || 'Digite o PIN', '').then(function (p) {
            if (!p) { return false; }
            var ok = hash(p) === pinHash();
            if (!ok) { App.UI.Toast.error('PIN incorreto.'); }
            return ok;
        });
    }

    App.Parental = {
        isAdultName: isAdultName,
        isHidden: isHidden,
        isUnlocked: function () { return unlocked; },
        hasPin: hasPin,
        pinFromFile: function () { return !!filePin; },

        /** Guarda quais categorias de um tipo são adultas (chamado pelo content.js). */
        registerCategories: function (type, cats) {
            var map = {};
            for (var i = 0; i < (cats || []).length; i++) {
                var c = cats[i];
                if (c && isAdultName(c.name)) { map[String(c.id)] = true; }
            }
            ids[type] = map;
            App.Storage.trySet(K_IDS, ids);
        },

        /** Item salvo (favorito / histórico) é adulto? */
        isAdultItem: function (it) {
            if (!it) { return false; }
            var t = it.type === 'episode' ? 'series' : it.type;
            return !!((ids[t] || {})[String(it.categoryId)]) ||
                   isAdultName(it.name) || isAdultName(it.categoryName) || isAdultName(it.seriesName);
        },

        /** Remove itens adultos de listas salvas enquanto o filtro estiver ativo. */
        filterSaved: function (list) {
            if (!isHidden()) { return list; }
            return (list || []).filter(function (it) { return !App.Parental.isAdultItem(it); });
        },

        filterCategories: function (cats) {
            if (!isHidden()) { return cats; }
            var out = [];
            for (var i = 0; i < (cats || []).length; i++) {
                if (!isAdultName(cats[i].name)) { out.push(cats[i]); }
            }
            return out;
        },

        /**
         * @param {string} type 'live' | 'movie' | 'series'
         * @param {Array} list
         * @param {function(): Promise<Array>} loadCats  carrega as categorias se ainda não conhecidas
         * @returns {Promise<Array>}
         */
        filterItems: function (type, list, loadCats) {
            if (!isHidden()) { return Promise.resolve(list); }
            var ready = ids[type] ? Promise.resolve() :
                Promise.resolve().then(loadCats).then(function (cats) {
                    App.Parental.registerCategories(type, cats);
                }, function () { ids[type] = {}; });
            return ready.then(function () {
                var map = ids[type] || {};
                var out = [];
                for (var i = 0; i < (list || []).length; i++) {
                    var it = list[i];
                    if (map[String(it.categoryId)] || isAdultName(it.name)) { continue; }
                    out.push(it);
                }
                if (out.length !== (list || []).length) {
                    log.info(type + ': ' + (list.length - out.length) + ' itens adultos ocultos');
                }
                return out;
            });
        },

        /** Mostra o conteúdo adulto nesta sessão (pede PIN). @returns {Promise<boolean>} */
        unlock: function () {
            return verifyPin('Digite o PIN para mostrar conteúdo adulto').then(function (ok) {
                if (ok) { unlocked = true; App.Bus.emit('parental:changed'); }
                return ok;
            });
        },

        lock: function () {
            unlocked = false;
            App.Bus.emit('parental:changed');
        },

        /** Liga/desliga o filtro de forma permanente (desligar pede PIN). */
        setFilterEnabled: function (enabled) {
            if (enabled) {
                App.Settings.set('adultHidden', true);
                unlocked = false;
                App.Bus.emit('parental:changed');
                return Promise.resolve(true);
            }
            return verifyPin('Digite o PIN para desativar o filtro').then(function (ok) {
                if (ok) { App.Settings.set('adultHidden', false); App.Bus.emit('parental:changed'); }
                return ok;
            });
        },

        changePin: function () {
            if (filePin) {
                return App.UI.Modal.alert('PIN', 'O PIN é definido na instalação (hesaplar.txt) e não muda pela TV.')
                    .then(function () { return false; });
            }
            if (!hasPin()) { return verifyPin(); }
            var step = hasPin() ? verifyPin('Digite o PIN atual') : Promise.resolve(true);
            return step.then(function (ok) {
                if (!ok) { return false; }
                return askNewPin().then(function (p) { return !!p; });
            });
        }
    };
})(window.App = window.App || {});
