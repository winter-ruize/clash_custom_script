const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = readFileSync(join(__dirname, "..", "custom.js"), "utf8");
const main = vm.runInNewContext(script + "\nmain");
const config = main({ proxies: [{ name: "US 01", type: "ss" }] });
const { rules, "rule-providers": providers, "proxy-groups": groups } = config;

function position(rule) {
  const index = rules.indexOf(rule);
  assert.notEqual(index, -1, rule);
  return index;
}

function groupOptions(names) {
  const result = main({ proxies: names.map(name => ({ name, type: "ss" })) });
  return new Map(result["proxy-groups"].map(group => [group.name, group.proxies]));
}

test("英文单词中的 us 不生成美国分组或改变 AI 默认选择", () => {
  const options = groupOptions(["Australia Sydney", "Russia-1", "Usage", "香港 Hysteria Plus"]);
  assert.ok(!options.has("美国节点ss"));
  assert.deepEqual([...options.get("其他节点")], ["Australia Sydney", "Russia-1", "Usage"]);
  assert.deepEqual([...options.get("香港节点ss")], ["香港 Hysteria Plus"]);
  assert.equal(options.get("AI节点")[0], "节点选择");
});

test("美国缩写兼容大小写、编号、分隔符及中文标签", () => {
  const names = ["US", "us01", "🇺🇸US_02", "[USA] 03", "线路-US节点", "United States", "洛杉矶"];
  const options = groupOptions(names);
  assert.deepEqual([...options.get("美国节点ss")], names);
  assert.ok(!options.has("其他节点"));
  assert.equal(options.get("AI节点")[0], "美国节点ss");
});

test("谷歌FCM 紧跟谷歌服务，选项一致且默认使用节点选择", () => {
  const googleIndex = groups.findIndex(group => group.name === "谷歌服务");
  assert.notEqual(googleIndex, -1);
  const fcm = groups[googleIndex + 1];
  assert.equal(fcm.name, "谷歌FCM");
  assert.equal(fcm.type, "select");
  assert.equal(fcm.proxies[0], "节点选择");
  assert.deepEqual(fcm.proxies, groups[googleIndex].proxies);
});

test("TikTok 与 AI 节点使用相同的美国优先顺序，无美国节点时回退到节点选择", () => {
  const group = groups.find(group => group.name === "TikTok");
  assert.equal(group?.type, "select");
  for (const [names, expected] of [
    [["US 2x", "US 01", "日本"], "美国节点ss"],
    [["US 2x", "日本"], "美国节点ss高倍"],
    [["日本"], "节点选择"]
  ]) {
    const options = groupOptions(names);
    assert.equal(options.get("TikTok")[0], expected);
    assert.deepEqual(options.get("TikTok"), options.get("AI节点"));
  }
});

test("规则引用有效，规则集和缓存路径没有重复或遗漏", () => {
  const policies = new Set(groups.map(group => group.name));
  assert.ok(!policies.has("全球直连"));
  policies.add("DIRECT");
  const references = new Set();
  const standalone = new Set();
  for (const rule of rules) {
    const parts = rule.split(",");
    const policy = parts.at(-1) === "no-resolve" ? parts.at(-2) : parts.at(-1);
    assert.ok(policies.has(policy), rule);
    // 同一规则集可以参与逻辑判断，再由独立规则兜底。
    for (const [, name] of rule.matchAll(/(?:^|\()RULE-SET,([^,)]+)/g)) {
      references.add(name);
    }
    if (parts[0] === "RULE-SET") {
      assert.ok(!standalone.has(parts[1]), rule);
      standalone.add(parts[1]);
    }
  }
  assert.deepEqual(references, new Set(Object.keys(providers)));
  const paths = Object.values(providers).map(provider => provider.path);
  assert.equal(new Set(paths).size, paths.length);
});

test("MetaCubeX 域名和 IP 用独立 MRS，ACL4SSR 按文件内容解析", () => {
  for (const { url, format, behavior } of Object.values(providers)) {
    if (url.includes("/MetaCubeX/")) {
      assert.match(url, /@meta\/geo\/(geosite|geoip)\/.+\.mrs$/);
      assert.equal(format, "mrs");
      assert.equal(behavior, url.includes("/geoip/") ? "ipcidr" : "domain");
    } else {
      assert.match(url, /\/ACL4SSR\/ACL4SSR@master\/Clash\/.+\.(list|yaml)$/);
      assert.equal(format, url.endsWith(".yaml") ? "yaml" : "text");
      assert.equal(behavior, "classical");
    }
  }
});

test("专用分组先于覆盖相同服务的通用规则", () => {
  const google = position("RULE-SET,geosite-google,谷歌服务");
  const ai = position("RULE-SET,geosite-category-ai-!cn,AI节点");
  const github = position("RULE-SET,geosite-github,节点选择");
  assert.ok(ai < google && ai < github);
  assert.ok(github < position("RULE-SET,geosite-microsoft,DIRECT"));
  assert.ok(position("RULE-SET,geosite-googlefcm,谷歌FCM") < google);
  assert.ok(position("RULE-SET,geosite-google@cn,DIRECT") < google);
  assert.ok(position("RULE-SET,geosite-youtube,油管视频") < google);
  assert.ok(position("RULE-SET,geosite-netflix,奈飞视频") < position("RULE-SET,acl-ProxyMedia,国外媒体"));
  const tiktok = position("RULE-SET,geosite-tiktok,TikTok");
  assert.match(providers["geosite-tiktok"].url, /\/geosite\/tiktok\.mrs$/);
  assert.ok(tiktok < position("RULE-SET,acl-ChinaMedia,国内媒体"));
  assert.ok(tiktok < position("RULE-SET,acl-ProxyMedia,国外媒体"));
  assert.ok(tiktok < position("RULE-SET,geosite-gfw,节点选择"));
});

test("SteamCN 和下载交集优先直连，连接服务器先于通用 Steam 规则", () => {
  const downloads = "geosite-category-game-platforms-download";
  assert.match(providers[downloads].url, /\/geosite\/category-game-platforms-download\.mrs$/);
  const intersection = position(`AND,((RULE-SET,geosite-steam),(RULE-SET,${downloads})),DIRECT`);
  assert.ok(position("RULE-SET,acl-SteamCN,DIRECT") < intersection);
  const connection = rules.findIndex(rule => rule.endsWith(",Steam 连接"));
  assert.ok(intersection < connection && connection < position("RULE-SET,geosite-steam,游戏平台"));
  assert.ok(!rules.some(rule => rule.startsWith(`RULE-SET,${downloads},`)));
});

test("Steam 连接默认直连，可切回游戏平台，仅匹配 cmp 和 ext 连接主机", () => {
  const group = groups.find(group => group.name === "Steam 连接");
  assert.equal(group.type, "select");
  assert.deepEqual([...group.proxies], ["DIRECT", "游戏平台"]);

  const connections = rules.filter(rule => rule.endsWith(",Steam 连接"));
  assert.equal(connections.length, 1);
  const [rule] = connections;
  assert.match(rule, /^DOMAIN-REGEX,/);
  // 保留对额外 Steam 域名例外的限制，尤其是 API 和整个 steamserver.net 后缀。
  assert.deepEqual(rules.filter(item => /^DOMAIN[^,]*,[^,]*steam/i.test(item)), connections);
  const pattern = new RegExp(rule.split(",")[1]);
  for (const host of ["cmp2-tyo3.steamserver.net", "ext1-sea1.steamserver.net", "ext12-hkg10.steamserver.net"]) {
    assert.match(host, pattern);
  }
  for (const host of [
    "api.steampowered.com", "cm1-hkg1.cm.steampowered.com", "steampipe.akamaized.net",
    "steamserver.net", "cm1.steamserver.net", "cmp-tyo3.steamserver.net", "ext1-sea.steamserver.net",
    "x.cmp2-tyo3.steamserver.net", "ext1-sea1.steamserver.net.example.org", "ext1-sea1xsteamserverxnet"
  ]) {
    assert.doesNotMatch(host, pattern);
  }
});

test("保留订阅的 DNS 设置，未配置时不新增 DNS", () => {
  const dns = { enable: true, "enhanced-mode": "fake-ip", "direct-nameserver": ["223.5.5.5"] };
  assert.deepEqual(main({ dns: structuredClone(dns) }).dns, dns);
  assert.ok(!("dns" in config));
});

test("保留用户例外、国内 IP 解析及默认直连兜底", () => {
  assert.equal(rules[0], "DOMAIN-SUFFIX,agentrouter.org,节点选择");
  assert.ok(position("RULE-SET,geosite-gfw,节点选择") < position("RULE-SET,geosite-cn,DIRECT"));
  assert.equal(rules.at(-2), "RULE-SET,geoip-cn,DIRECT");
  assert.equal(rules.at(-1), "MATCH,漏网之鱼");
  assert.equal(groups.find(group => group.name === "漏网之鱼").proxies[0], "DIRECT");
});
