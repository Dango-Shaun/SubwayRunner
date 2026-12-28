import { marked } from 'marked';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';

const pages = [
  ['guide', '运行指南', 'README.md'],
  ['requirements', '需求规格', 'docs/requirements/requirements.md'],
  ['design', '软件设计', 'docs/design/design.md'],
  ['testing', '测试报告', 'docs/testing/report.md'],
  ['dialogue', '协作记录', 'docs/development/dialogue.md'],
  ['versions', '版本沿革', 'CHANGELOG.md'],
];
const refs = new Map(pages.map(([id, , file]) => [file, '#' + id]));
refs.set('验收手册.html', '#guide');
const sections = pages.map(([id, label, file], i) => {
  const source = readFileSync(file, 'utf8');
  if (source.match(/^# /gm)?.length !== 1) throw Error(file + ': 需要单一标题');
  const content = marked.parse(source).replace(/href="([^"]+)"/g, (_, href) => {
    if (href.startsWith('https://')) return 'href="' + href + '"';
    const path = posix.join(posix.dirname(file), decodeURIComponent(href));
    if (!refs.has(path) && !existsSync(path)) throw Error('找不到 ' + path);
    return 'href="' + (refs.get(path) || encodeURI(path)) + '"';
  });
  const gallery = id === 'testing' ? '<div class="gallery">' +
    [['menu','主菜单'],['running','普通模式'],['pause','暂停'],['result','结算'],['restart','重开']]
      .map(([name, title]) => {
        const path = 'docs/testing/evidence/' + name + '.jpg';
        if (!existsSync(path)) throw Error(path);
        return `<a href="${path}"><img loading="lazy" alt="${title}实测截图" src="${path}">${title}</a>`;
      }).join('') + '</div>' : '';
  return `<article id="${id}"><div class="stop">0${i+1} &nbsp; / &nbsp; ${label}</div>${content}${gallery}</article>`;
}).join('\n');

const nav = pages.map(([id,label], i) => `<a href="#${id}"><b>0${i+1}</b>${label}</a>`).join('');
const html = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>地铁跑酷 · 工程验收手册</title>
<style>
*{box-sizing:border-box}html{scroll-padding-top:20px}body{margin:0;background:#edf1eb;color:#1b312d;font:16px/1.8 "Microsoft YaHei",sans-serif}
main{max-width:1190px;margin:0 auto;padding:30px;display:grid;grid-template-columns:195px minmax(0,1fr);gap:28px}
aside{position:sticky;top:30px;align-self:start}aside strong{font:800 17px/1.3 Arial;letter-spacing:1px}
nav{margin:28px 0;border-left:2px solid #b8c7bf}nav a{display:block;padding:9px 14px;text-decoration:none}nav b{font:12px monospace;margin-right:13px}
a{color:#17634f;text-underline-offset:4px}nav a:hover,nav a:focus{background:#d6e5d7}aside>a{display:block;padding:12px;text-align:center;background:#153c34;color:#e5fa76;text-decoration:none;border-radius:6px}
header{padding:60px 36px 34px;background:linear-gradient(80deg,#0c2724f5,#12293635),url(src/assets/station-dusk.jpg) center 57%/cover;color:white;border-radius:12px}
header small{color:#e3fb77;letter-spacing:3px;font-weight:bold}header div{font-size:clamp(27px,4vw,47px);font-weight:800;letter-spacing:2px}
article{margin:18px 0 30px;background:white;border:1px solid #dae2dc;padding:clamp(18px,3vw,42px);border-radius:12px;overflow-wrap:anywhere}
.stop{color:#28715b;letter-spacing:2px;font:bold 14px monospace}h1{font-size:27px;line-height:1.4;margin:14px 0 6px}h2{margin:30px 0 12px;font-size:21px}h3{font-size:17px}
em{font-size:14px;color:#537068;font-style:normal}hr{border:none;border-top:1px solid #d9e3dc;margin:24px 0}
table{width:100%;font-size:14px;line-height:1.6;border-collapse:collapse}th,td{text-align:left;padding:10px;vertical-align:top;border-bottom:1px solid #dae6de}th{background:#21453e;color:white}td:first-child{font-weight:600;min-width:75px}tr:nth-child(even){background:#f3f7f3}pre{padding:14px;background:#e9f1ed;white-space:pre-wrap;overflow-wrap:anywhere}code{font-size:14px}
.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;text-align:center}.gallery img{display:block;width:100%;border-radius:5px}
@media(max-width:800px){main{display:block;padding:12px}aside{position:static;margin-bottom:18px}nav{display:flex;flex-wrap:wrap;margin:8px 0}nav a{padding:6px 9px}nav b{display:none}td,th{padding:5px}table{font-size:12px}td:first-child{min-width:44px}}
@page{size:A4;margin:16mm}
@media print{body,table{background:white;color:black;font-size:10pt}aside,header{display:none}main{display:block;padding:0}article{border:0;margin:0;padding:0;break-before:page}article:first-of-type{break-before:auto}h1,h2,h3{break-after:avoid}tr,pre,.gallery a{break-inside:avoid}td,th{color:black;padding:5px}th{border:1px solid #aaa;background:#eee}}
</style>
<main><aside><strong>SUBWAY<br>RUNNER</strong><nav>${nav}</nav><a href="地铁跑酷.html">启动离线游戏 ↗</a></aside>
<div><header><small>SUBWAY RUNNER &nbsp; / &nbsp; V1.1</small><div>地铁跑酷 · 验收手册</div>运行说明 · 设计决策 · 复测证据</header>
${sections}</div></main></html>`;
writeFileSync('验收手册.html', html);
console.log('已生成六章验收手册，相对链接检查通过。');
