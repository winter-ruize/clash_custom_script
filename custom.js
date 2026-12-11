function main(config) {
  // 提示标签只匹配名称开头；可带常见装饰，不匹配正常节点的提示后缀。
  const noticeNodePatterns = [
    /^\s*支持\s*AI\s*[:：]/i,
    /^(?:\s|📊|📈|📉|♻️?|📢|📣|ℹ️?|\[|【|\(|（)*(?:剩余(?:可用)?流量|流量剩余|可用流量|已用流量|总流量|流量重置(?:时间|日期))\s*[\]】)）]?\s*(?:[:：=]|\d|$)/,
    /^(?:\s|📅|🗓️?|⏳|⌛|⏰|📢|📣|ℹ️?|\[|【|\(|（)*(?:到期时间|到期日期|过期时间|过期日期|(?:套餐|订阅)到期(?:时间|日期)?)\s*[\]】)）]?\s*(?:[:：=]|\d|$)/,
    // 官网标签须位于开头（可带常见装饰），保留真实节点的官网后缀。
    /^(?:\s|🌐|🔗|🏠|📢|📣|ℹ️?|\[|【|\(|（)*(?:官网(?:地址|网址)?|官方网站|官方地址)\s*[\]】)）]?\s*(?:[:：=]|https?\\?:\/\/|$)/i
  ];
  const allProxies = (config.proxies || []).filter((proxy) =>
    !proxy || typeof proxy.name !== "string" ||
    !noticeNodePatterns.some((pattern) => pattern.test(proxy.name))
  );
  // 同步源节点列表，避免 include-all 分组再次纳入提示条目。
  if (Array.isArray(config.proxies)) config.proxies = allProxies;

  // 地区匹配规则：按订阅内实际节点生成“地区 + 协议”分组，避免空分组。
  const regionFilters = {
    "香港节点": {
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Hong_Kong.png",
      filter: "(?i)港|HK|hk|Hong Kong|HongKong|hongkong"
    },
    "台湾节点": {
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Taiwan.png",
      filter: "(?i)台|新北|彰化|TW|Taiwan"
    },
    "美国节点": {
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/United_States.png",
      filter: "(?i)美|波特兰|达拉斯|俄勒冈|凤凰城|费利蒙|硅谷|拉斯维加斯|洛杉矶|圣何塞|圣克拉拉|西雅图|芝加哥|US|United States"
    },
    "狮城节点": {
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Singapore.png",
      filter: "(?i)新加坡|坡|狮城|SG|Singapore"
    },
    "日本节点": {
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Japan.png",
      filter: "(?i)日本|川日|东京|大阪|泉日|埼玉|沪日|深日|JP|Japan"
    },
    "韩国节点": {
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Korea.png",
      filter: "(?i)KR|Korea|KOR|首尔|韩|韓"
    }
  };

  const stripInlineIgnoreCase = (pattern) => pattern.replace(/\(\?i\)/g, "");
  const toJsRegex = (pattern) => new RegExp(stripInlineIgnoreCase(pattern), "i");
  // 分类时忽略网址及裸域名，避免其中的地区或标签信息触发误匹配。
  const getRegionMatchName = (name) => typeof name === "string"
    ? name
      .replace(/https?\\?:\/\/\S+/gi, " ")
      .replace(/(^|[^a-z0-9_.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?![a-z0-9_.-])(?::\d+)?(?:[/?#]\S*)?/gi, "$1 ")
    : "";

  const isHighMultiplier = (name) => {
    if (name.includes("高倍")) return true;
    // 只识别完整倍率标记，避免将节点编号或低倍率的小数部分误判为高倍。
    const multiplierPattern = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)\s*[x×](?=$|[^a-z0-9.])/gi;
    let match;
    while ((match = multiplierPattern.exec(name)) !== null) {
      if (Number(match[1]) > 1) return true;
    }
    return false;
  };

  // 自动选择仅使用非高倍节点；无可选节点时拒绝连接，仍可手动切换。
  const autoProxyNames = [...new Set(allProxies
    .filter((proxy) => proxy && typeof proxy.name === "string" && proxy.name.trim() &&
      !isHighMultiplier(getRegionMatchName(proxy.name)))
    .map((proxy) => proxy.name))];

  const nodeGroupNames = [];
  const protocolGroupsByRegion = new Map();

  // 按地区、实际 type 和家宽/高倍标记分类，四种标记组合分别成组。
  const addProtocolGroups = (regionName, proxies, icon) => {
    const groupedNodes = new Map();
    for (const proxy of proxies) {
      if (!proxy || typeof proxy.name !== "string" || !proxy.name || typeof proxy.type !== "string") continue;
      const protocol = proxy.type.trim().toLowerCase();
      if (!protocol) continue;
      const matchName = getRegionMatchName(proxy.name);
      const isHome = matchName.includes("家宽");
      const isHigh = isHighMultiplier(matchName);
      const tags = `${isHome ? "家宽" : ""}${isHigh ? "高倍" : ""}`;
      const groupName = `${regionName}${protocol}${tags}`;
      if (!groupedNodes.has(groupName)) groupedNodes.set(groupName, new Set());
      groupedNodes.get(groupName).add(proxy.name);
    }
    const groups = Array.from(groupedNodes, ([name, names]) => ({
      name,
      icon,
      type: "url-test",
      proxies: [...names],
      interval: 300,
      tolerance: 50
    }));
    protocolGroupsByRegion.set(regionName, groups);
    nodeGroupNames.push(...groups.map((group) => group.name));
  };

  for (const [regionName, regionConfig] of Object.entries(regionFilters)) {
    const regex = toJsRegex(regionConfig.filter);
    const matchedProxies = allProxies.filter((proxy) =>
      proxy && proxy.name && regex.test(getRegionMatchName(proxy.name))
    );

    if (matchedProxies.length > 0) {
      addProtocolGroups(regionName, matchedProxies, regionConfig.icon);
    }
  }

  const excludePatternBody = Object.values(regionFilters)
    .map((regionConfig) => stripInlineIgnoreCase(regionConfig.filter))
    .join("|");
  const otherRegex = new RegExp(excludePatternBody, "i");
  const otherProxies = allProxies.filter((proxy) =>
    proxy && typeof proxy.name === "string" && proxy.name.trim() && !otherRegex.test(getRegionMatchName(proxy.name))
  );
  const hasOtherNodes = otherProxies.length > 0;
  if (hasOtherNodes) nodeGroupNames.push("其他节点");

  const pick = (items) => {
    const validGroupNames = new Set([
      "节点选择",
      "自动选择",
      "手动切换",
      "DIRECT",
      ...nodeGroupNames
    ]);
    return [...new Set(items)].filter((item) => validGroupNames.has(item));
  };

  const policyProxyOptions = pick(["自动选择", ...nodeGroupNames, "手动切换", "DIRECT"]);
  const proxyFirstOptions = pick(["节点选择", "自动选择", ...nodeGroupNames, "手动切换", "DIRECT"]);
  const directFirstOptions = pick(["DIRECT", "节点选择", "自动选择", ...nodeGroupNames, "手动切换"]);
  // AI 默认选择现有美国分组，优先非高倍；没有美国分组时沿用代理优先选项。
  const usGroupNames = (protocolGroupsByRegion.get("美国节点") || []).map((group) => group.name);
  const aiProxyOptions = pick([
    ...usGroupNames.filter((name) => !name.endsWith("高倍")),
    ...usGroupNames.filter((name) => name.endsWith("高倍")),
    ...proxyFirstOptions
  ]);

  const proxyGroups = [
    {
      name: "GLOBAL",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Global.png",
      "include-all": true,
      type: "select",
      proxies: pick(["节点选择", "自动选择", "手动切换", ...nodeGroupNames])
    },
    {
      name: "节点选择",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Proxy.png",
      type: "select",
      proxies: policyProxyOptions
    },
    {
      name: "自动选择",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Auto.png",
      type: "url-test",
      proxies: autoProxyNames.length > 0 ? autoProxyNames : ["REJECT"],
      interval: 300,
      tolerance: 50
    },
    {
      name: "手动切换",
      icon: "https://testingcf.jsdelivr.net/gh/shindgewongxj/WHATSINStash@master/icon/select.png",
      "include-all": true,
      type: "select"
    },
    {
      name: "谷歌服务",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Google_Search.png",
      type: "select",
      proxies: proxyFirstOptions
    },
    {
      name: "AI节点",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Bot.png",
      type: "select",
      proxies: aiProxyOptions
    },
    {
      name: "油管视频",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/YouTube.png",
      type: "select",
      proxies: proxyFirstOptions
    },
    {
      name: "游戏平台",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Game.png",
      type: "select",
      proxies: proxyFirstOptions
    },
    {
      name: "奈飞视频",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Netflix.png",
      type: "select",
      proxies: proxyFirstOptions
    },
    {
      name: "国外媒体",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/ForeignMedia.png",
      type: "select",
      proxies: proxyFirstOptions
    },
    {
      name: "国内媒体",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/DomesticMedia.png",
      type: "select",
      proxies: directFirstOptions
    },
    {
      name: "谷歌FCM",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Google_Search.png",
      type: "select",
      proxies: directFirstOptions
    },
    {
      name: "苹果服务",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Apple.png",
      type: "select",
      proxies: directFirstOptions
    },
    {
      name: "微软商店",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Microsoft.png",
      type: "select",
      proxies: directFirstOptions
    },
    {
      name: "全球直连",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Direct.png",
      type: "select",
      proxies: ["DIRECT", "节点选择", "自动选择"]
    },
    {
      name: "漏网之鱼",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Final.png",
      type: "select",
      proxies: directFirstOptions
    }
  ];

  for (const groups of protocolGroupsByRegion.values()) {
    proxyGroups.push(...groups);
  }

  if (hasOtherNodes) {
    proxyGroups.push({
      name: "其他节点",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Global.png",
      type: "url-test",
      proxies: [...new Set(otherProxies.map((proxy) => proxy.name))],
      interval: 300,
      tolerance: 50
    });
  }

  config["proxy-groups"] = proxyGroups;

  config["rule-providers"] = {
    LocalAreaNetwork: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/LocalAreaNetwork.list",
      path: "./ruleset/LocalAreaNetwork.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    UnBan: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/UnBan.list",
      path: "./ruleset/UnBan.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    GoogleServer: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Google.list",
      path: "./ruleset/Google.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    GoogleFCM: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/GoogleFCM.list",
      path: "./ruleset/GoogleFCM.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    GoogleCN: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/GoogleCN.list",
      path: "./ruleset/GoogleCN.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    SteamCN: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/SteamCN.list",
      path: "./ruleset/SteamCN.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Bing: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Bing.list",
      path: "./ruleset/Bing.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    OneDrive: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/OneDrive.list",
      path: "./ruleset/OneDrive.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Microsoft: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Microsoft.list",
      path: "./ruleset/Microsoft.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Apple: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Apple.list",
      path: "./ruleset/Apple.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Telegram: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Telegram.list",
      path: "./ruleset/Telegram.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    "AI平台-国外": {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/AI.list",
      path: "./ruleset/AI.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    NetEaseMusic: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/NetEaseMusic.list",
      path: "./ruleset/NetEaseMusic.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Epic: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Epic.list",
      path: "./ruleset/Epic.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Origin: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Origin.list",
      path: "./ruleset/Origin.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Sony: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Sony.list",
      path: "./ruleset/Sony.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Steam: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Steam.list",
      path: "./ruleset/Steam.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Nintendo: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Nintendo.list",
      path: "./ruleset/Nintendo.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    YouTube: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/YouTube.list",
      path: "./ruleset/YouTube.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Netflix: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Netflix.list",
      path: "./ruleset/Netflix.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Bahamut: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Ruleset/Bahamut.list",
      path: "./ruleset/Bahamut.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    ChinaMedia: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/ChinaMedia.list",
      path: "./ruleset/ChinaMedia.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    ProxyMedia: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/ProxyMedia.list",
      path: "./ruleset/ProxyMedia.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    ProxyGFWlist: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/ProxyGFWlist.list",
      path: "./ruleset/ProxyGFWlist.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    },
    ChinaDomain: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/ChinaDomain.list",
      path: "./ruleset/ChinaDomain.list",
      behavior: "domain",
      interval: 86400,
      format: "text",
      type: "http"
    },
    ChinaCompanyIp: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/ChinaCompanyIp.list",
      path: "./ruleset/ChinaCompanyIp.list",
      behavior: "ipcidr",
      interval: 86400,
      format: "text",
      type: "http"
    },
    Download: {
      url: "https://testingcf.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Download.list",
      path: "./ruleset/Download.list",
      behavior: "classical",
      interval: 86400,
      format: "text",
      type: "http"
    }
  };
  config["rules"] = [
    "RULE-SET,LocalAreaNetwork,全球直连",
    "RULE-SET,UnBan,全球直连",
    "RULE-SET,GoogleServer,谷歌服务",
    "RULE-SET,GoogleFCM,谷歌FCM",
    "RULE-SET,GoogleCN,全球直连",
    "RULE-SET,SteamCN,全球直连",
    "RULE-SET,Bing,全球直连",
    "RULE-SET,OneDrive,全球直连",
    "DOMAIN-SUFFIX,store.microsoft.com,微软商店",
    "DOMAIN,storeedgefd.dsx.mp.microsoft.com,微软商店",
    "DOMAIN,displaycatalog.mp.microsoft.com,微软商店",
    "DOMAIN,purchase.mp.microsoft.com,微软商店",
    "DOMAIN,licensing.mp.microsoft.com,微软商店",
    "DOMAIN,tlu.dl.delivery.mp.microsoft.com,微软商店",
    "DOMAIN,fe3.delivery.mp.microsoft.com,微软商店",
    "DOMAIN,storecatalogrevocation.storequality.microsoft.com,微软商店",
    "RULE-SET,Microsoft,全球直连",
    "RULE-SET,Apple,苹果服务",
    "RULE-SET,AI平台-国外,AI节点",
    "RULE-SET,Epic,游戏平台",
    "RULE-SET,Origin,游戏平台",
    "RULE-SET,Sony,游戏平台",
    "RULE-SET,Steam,游戏平台",
    "RULE-SET,Nintendo,游戏平台",
    "RULE-SET,YouTube,油管视频",
    "RULE-SET,Netflix,奈飞视频",
    "RULE-SET,ChinaMedia,国内媒体",
    "RULE-SET,ProxyMedia,国外媒体",
    "RULE-SET,Telegram,节点选择",
    "RULE-SET,ProxyGFWlist,节点选择",
    "RULE-SET,ChinaDomain,全球直连",
    "RULE-SET,ChinaCompanyIp,全球直连",
    "RULE-SET,Download,全球直连",
    "GEOIP,CN,全球直连",
    "MATCH,漏网之鱼"
  ];
  return config;
}
