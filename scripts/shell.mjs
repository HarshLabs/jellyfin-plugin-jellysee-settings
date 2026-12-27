// The first paint, before any script: the page's own layout with placeholders, and a way out if nothing loads.
import {writeFileSync} from 'node:fs';
import text from '../Jellyfin.Plugin.JellySeeSettings/Configuration/strings.js';
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const tabs=['people','devices','plugin'].map((k,i)=>`<button type="button" disabled${i?'':' aria-current="true"'}>${escape(text[k])}</button>`).join('');
const ghost=(size='')=>`<i class="ghost${size&&' '+size}"></i>`;
// Real rows differ in length, so these do too.
const row=(name,value,state='s')=>`<div class="setting"><div class="open"><span class="name">${ghost(name)}</span><span class="value">${ghost(value)}</span><span class="decision"><span class="different">${ghost(state)}</span></span></div></div>`;
const rows=[['m','xs'],['l','xs'],['m','s'],['s','xs'],['l','xs'],['m','s']].map(x=>row(...x)).join('');
writeFileSync('Jellyfin.Plugin.JellySeeSettings/Configuration/page.html',
`<div id="jellySeePage" data-role="page" class="page type-interior pluginConfigurationPage" data-controller="__plugin/JellySeeSettings-entry.js">
    <link class="jsset-style" rel="stylesheet" href="configurationpage?name=JellySeeSettings-page.css">
    <div data-role="content"><main class="content-primary"><div class="jsset" data-title="${escape(text.title)}" data-error="${escape(text.boot)}" data-retry="${escape(text.retry)}" data-reload="${escape(text.reloadAction)}"><div class="loading">
        <h1>${escape(text.title)}</h1>
        <p class="unseen" role="status">${escape(text.loading)}</p>
        <div class="tabs" aria-hidden="true">${tabs}</div>
        <div class="slow"><p>${escape(text.fallback)}</p></div>
        <div class="layout ghosts" aria-hidden="true">
            <div class="desktop">${ghost('m')}${ghost('s')}${ghost('m')}${ghost('s')}${ghost('m')}</div>
            <div class="editor">
                <div class="target"><div class="heading">${ghost('person')}</div><p>${ghost('l')}</p></div>
                <div class="field"></div>
                <div class="field"></div>
                <div class="settings"><div class="managed"><h3>${ghost('m')}</h3>${rows}</div></div>
            </div>
        </div>
    </div></div></main></div>
</div>
`);
