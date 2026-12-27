"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const crypto=require("node:crypto");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name));
const supplied="../shared/游城拓荒/";
const base=supplied+"04_官方图片素材/宣传图/官网KV与官方宣传图/";
const files=new Set(require("../web-files.json"));
const references=require("../reference/originals.json");
const examples=require("../reference/event-index.json");
const data=require("../core/data.js");
const context=vm.createContext({FrontierData:data,window:{}});
vm.runInContext(read("kit.js").toString(),context);
const ui=context.window.FrontierUI;

test("发布清单覆盖所有本地图片、字体、脚本和样式，无临时资源依赖",()=>{
  for (const file of files) {
    assert.ok(fs.statSync(path.join(root,file)).isFile(),file);
    assert.doesNotMatch(file,/(?:^|\/)(?:tmp|host|tests|windows|android|\.\.)(?:\/|$)/i);
    if (!/\.(?:css|html|js)$/.test(file)||file.startsWith("vendor/"))continue;
    const text=read(file).toString();
    for(const [_,asset] of text.matchAll(/(?:href=["']|src=["']|url\(["']?)([a-z0-9./-]+\.(?:jpg|png|css|js|woff2?))/gi)){
      assert.ok(files.has(asset),file+" 引用了未打包的 "+asset);
    }
  }
  for(const name of fs.readdirSync(path.join(root,"assets")))assert.ok(files.has("assets/"+name),name);
  for(const id of ["rock","ore","iron","pure","score","cash","first","build","move","deploy","shift","special","explore","style"]){
    const match=ui.mark(id).match(/(?:src="|url\()([^")]+)[")]/);
    assert.ok(match&&files.has(match[1]),"缺少图标 "+id);
  }
});

test("设施、移动城市、样式、影响力与事件原图的坐标和所用文件应匹配本地索引",()=>{
  const seen=new Set();
  for (const [id,[file,width,height,box,rotation]] of Object.entries(ui.original)) {
    const region=references.sprites[id==="works"?"works-guide":id]||examples.sprites[id.replace(/^event-/,"")];
    assert.ok(region,id);
    const source=references.sources[region.source]||examples.sources[region.source];
    const dest=file.startsWith("@")?"reference/"+file.slice(1):"assets/"+file;
    assert.ok(files.has(dest),dest);
    assert.equal(width,source.width,id);
    assert.equal(height,source.height,id);
    assert.deepEqual([...box],region.box,id);
    const [x,y,w,h]=box;
    assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height,id);
    assert.equal(rotation,region.rotate,id);
    if (!seen.has(dest)) {
      assert.equal(crypto.createHash("sha256").update(read(dest)).digest("hex"),source.sha256,dest);
      seen.add(dest);
    }
  }
  assert.equal(Object.keys(ui.original).length,47);
  assert.equal(data.facilities().filter(x=>ui.original[x.id.split("-")[0]]).length,24);
  assert.equal(data.facilities().filter(x=>!ui.original[x.id.split("-")[0]]).length,17);
  for(const f of [data.tower(),data.extension(0),...data.styles,...require("../core/enterprise-cards.js").styles,...require("../core/enterprise-cards.js").facilities()]) assert.ok(ui.original[f.id.split("-")[0]],f.name);
  const printed=Object.values(data.events(4)).flat().filter(card=>!card.trial);
  assert.equal(printed.filter(card=>ui.original["event-"+card.sourceId]).length,2);
  for(const color of ["green","yellow","red"])assert.ok(ui.original["compass-"+color]);
});

test("玩家头像和角色正面沿用实拍 08，首页沿用所给的标志和主视觉",()=>{
  for(const [dest,source] of Object.entries({
    "roles.jpg":supplied+"06_实拍参考/cv37222941_08.jpg",
    "logo.png":base+"官方LOGO_铸基者.png",
    "city.png":base+"官网装饰图_移动城市小车.png",
    "key.png":base+"官网主视觉KV_铸基者.png"
  })) {
    assert.ok(read("assets/"+dest).equals(read(source)),dest);
  }
  for(const role of [...data.roles,...data.enterpriseRoles]) assert.match(ui.roleArt(role.id),/assets\/roles\.jpg/);
  for(let n=0;n<5;n++) assert.match(ui.face(n),/assets\/roles\.jpg/);
  assert.match(ui.face(5),/assets\/bird\.png/);
});

for(const [dest,source] of Object.entries({
  "infected-key.png":base+"官网主视觉KV_感染者.png",
  "infected-logo.png":base+"官方LOGO_感染者.png",
  "operators.jpg":supplied+"06_实拍参考/cv37222941_09.jpg",
  "partners.png":supplied+"04_官方图片素材/规则书内页/官方公告长图/拓荒指南_企业刷分.png"
})){
  test(dest+" 列入发布清单并与本地原图 "+path.basename(source)+" 逐字节一致",()=>{
    const asset="assets/"+dest;
    assert.ok(files.has(asset),asset);
    assert.ok(read(asset).equals(read(source)),asset+" 与 "+source+" 不一致");
  });
}

test("八名企业扩展干员取自实拍 09，企业办事处取自企业刷分指南",()=>{
  const {roles}=require("../core/operators.js");
  assert.equal(roles.length,8);
  for(const role of roles) assert.match(ui.roleArt(role.id),/assets\/operators\.jpg/,role.name);
  assert.equal(ui.original.bureau[0],"partners.png");
});
test("感染者原牌、企业家与干员插图校验完整，四十面抉择可按轮次打开",()=>{
  const photos=require("../reference/infected-plates.json").photos;
  const refs=require("../reference/infected.json");
  const sha=name=>crypto.createHash("sha256").update(read(name)).digest("hex");
  assert.equal(Object.keys(photos).length,18);
  assert.equal(Object.keys(refs.illustrations).length,16);
  assert.equal(sha("../"+refs.source),refs.sha256);
  for(const [num,{file,sha256}] of Object.entries(photos)){
    assert.equal(file,"reference/infected/cards"+num+".jpg");
    assert.ok(files.has(file));assert.equal(sha(file),sha256,file);
  }
  for(const [name,info] of Object.entries(refs.illustrations)){
    const file="reference/infected/"+name+".png";
    assert.ok(files.has(file));assert.equal(sha(file),info.sha256,file);
    assert.equal(read(file).readUInt32BE(16),info.width);
    assert.equal(read(file).readUInt32BE(20),info.height);
  }
  const stage=vm.createContext({FrontierData:data,window:{},document:{addEventListener(){}}});
  for(const file of ["kit.js","infected.js"])vm.runInContext(read(file).toString(),stage);
  const extension=stage.window.FrontierUI.infected;
  for(const [name,a,b,sides] of [["agnes",22,23,"ABBA"],["paul",24,25,"ABBB"],
      ["pioneer",19,21,"AAAA"],["tiago",28,29,"AAAA"],["martin",26,27,"AAAA"]]){
    for(let k=0;k<4;k++)for(const side of ["A","B"]){
      assert.equal(extension.findPhoto(name,2*k+1,side),side===sides[k]?a:b);
    }
  }
  const extra=require("../core/enterprise-cards.js");
  for(const item of [...extra.facilities(true).filter(f=>f.infected),...extra.martinFacilities(),extra.coreTower()]){
    assert.match(extension.facility(item),/infected\/cards1[68]\.jpg/,item.name);
  }
});
