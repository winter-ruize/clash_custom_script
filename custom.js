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
      // US 和 USA 可紧邻编号或中文标签，避免匹配 Australia、Russia 和 Plus。
      filter: "(?i)美|波特兰|达拉斯|俄勒冈|凤凰城|费利蒙|硅谷|拉斯维加斯|洛杉矶|圣何塞|圣克拉拉|西雅图|芝加哥|(?:^|[^a-z])USA?(?:$|[^a-z])|United States"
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
    const groups = Array.from(groupedNodes, ([name, names]) => {
      const isHigh = name.endsWith("高倍");
      return {
        name,
        icon,
        type: isHigh ? "select" : "url-test",
        proxies: [...names],
        ...(isHigh ? {} : { interval: 300, tolerance: 50 })
      };
    });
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
  // AI 和 TikTok 默认选择现有美国分组，优先非高倍；没有美国分组时沿用代理优先选项。
  const usGroupNames = (protocolGroupsByRegion.get("美国节点") || []).map((group) => group.name);
  const usFirstOptions = pick([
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
      proxies: usFirstOptions
    },
    {
      name: "油管视频",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/YouTube.png",
      type: "select",
      proxies: proxyFirstOptions
    },
    {
      name: "TikTok",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/TikTok.png",
      type: "select",
      proxies: usFirstOptions
    },
    {
      name: "游戏平台",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Game.png",
      type: "select",
      proxies: proxyFirstOptions
    },
    {
      name: "Steam 连接",
      icon: "https://testingcf.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Steam.png",
      type: "select",
      proxies: ["DIRECT", "游戏平台"]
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
      type: "select",
      proxies: [...new Set(otherProxies.map((proxy) => proxy.name))]
    });
  }

  config["proxy-groups"] = proxyGroups;

  // 规则下载入口与图标分开，便于单独更换镜像。
  const ruleCdn = "https://cdn.jsdelivr.net/gh";
  const meta = `${ruleCdn}/MetaCubeX/meta-rules-dat@meta/geo`;
  const acl = `${ruleCdn}/ACL4SSR/ACL4SSR@master/Clash`;
  const providers = {};
  const rules = ["DOMAIN-SUFFIX,agentrouter.org,节点选择"];

  // 将注册和匹配分开，允许逻辑规则引用同一份缓存。
  const registerSet = (name, url, behavior, format) => {
    providers[name] = {
      type: "http",
      url,
      path: `./ruleset/${name}.${format === "text" ? "list" : format}`,
      behavior,
      format,
      interval: 86400
    };
    return name;
  };
  const routeSet = (name, policy, noResolve = false) => {
    rules.push(`RULE-SET,${name},${policy}${noResolve ? ",no-resolve" : ""}`);
  };
  const registerSite = (tag) =>
    registerSet(`geosite-${tag}`, `${meta}/geosite/${tag}.mrs`, "domain", "mrs");
  const site = (tag, policy) => routeSet(registerSite(tag), policy);
  const ip = (tag, policy, noResolve = true) => {
    const name = registerSet(`geoip-${tag}`, `${meta}/geoip/${tag}.mrs`, "ipcidr", "mrs");
    routeSet(name, policy, noResolve);
  };
  const aclService = (file, policy) => {
    const name = file.split("/").pop().replace(/\.[^.]+$/, "");
    const format = file.endsWith(".yaml") ? "yaml" : "text";
    routeSet(registerSet(`acl-${name}`, `${acl}/${file}`, "classical", format), policy);
  };

  site("private", "DIRECT");
  ip("private", "DIRECT");
  aclService("UnBan.list", "DIRECT");

  // FCM 还需要旧版 mobile-gtalk 域名和独立的推送 IP。
  site("googlefcm", "谷歌FCM");
  aclService("Ruleset/GoogleFCM.list", "谷歌FCM");

  // AI 优先于 Google、GitHub 和微软，仅补充上游未覆盖的服务域名。
  site("category-ai-!cn", "AI节点");
  rules.push(
    "DOMAIN,api.together.xyz,AI节点",
    "DOMAIN,sydney.bing.com,AI节点",
    "DOMAIN-SUFFIX,ai.azure.com,AI节点"
  );
  site("google@cn", "DIRECT");
  site("youtube", "油管视频");
  site("tiktok", "TikTok");
  site("google", "谷歌服务");
  site("netflix", "奈飞视频");
  ip("netflix", "奈飞视频");
  site("telegram", "节点选择");
  ip("telegram", "节点选择");

  // 微软集合也包含 GitHub。保留 OneDrive 的进程和短链规则。
  site("github", "节点选择");
  site("gitlab", "节点选择");
  aclService("OneDrive.list", "DIRECT");
  site("microsoft", "DIRECT");
  aclService("Apple.list", "苹果服务");

  // SteamCN 优先。下载清单还含 Epic 和 PlayStation，只直连其中的 Steam 资源。
  aclService("Ruleset/SteamCN.list", "DIRECT");
  const steam = registerSite("steam");
  const gameDownloads = registerSite("category-game-platforms-download");
  rules.push(`AND,((RULE-SET,${steam}),(RULE-SET,${gameDownloads})),DIRECT`);
  // 仅分出 cmp、ext 连接服务器。cm.steampowered.com 仍由 SteamCN 直连。
  rules.push("DOMAIN-REGEX,^(cmp|ext)[0-9]+-[a-z]{3}[0-9]+\\.steamserver\\.net$,Steam 连接");
  routeSet(steam, "游戏平台");

  site("epicgames", "游戏平台");
  site("ea", "游戏平台");
  site("nintendo", "游戏平台");
  aclService("Ruleset/Sony.list", "游戏平台");

  // ACL4SSR 的 YAML 版跳过了 Mihomo 不支持的 URL-REGEX，也注释了进程规则。
  aclService("Providers/ChinaMedia.yaml", "国内媒体");
  aclService("Providers/ProxyMedia.yaml", "国外媒体");
  rules.push(
    "PROCESS-NAME,com.viu.pad,国外媒体",
    "PROCESS-NAME,com.viu.phone,国外媒体",
    "PROCESS-NAME,com.vuclip.viu,国外媒体"
  );

  // 只对 GFW 清单中的剩余域名走代理，其余继续匹配国内规则或漏网之鱼。
  site("gfw", "节点选择");
  site("cn", "DIRECT");
  ip("google", "谷歌服务");
  aclService("Providers/Download.yaml", "DIRECT");
  for (const app of [
    "aria2c", "fdm", "Folx", "NetTransport", "Thunder", "Transmission",
    "uTorrent", "WebTorrent", "WebTorrent Helper", "qbittorrent",
    "DownloadService", "Weiyun", "baidunetdisk"
  ]) {
    rules.push(`PROCESS-NAME,${app}.exe,DIRECT`);
  }

  // 仅最后的国内 IP 判断允许触发解析，延续原 GEOIP,CN 的兜底行为。
  ip("cn", "DIRECT", false);
  rules.push("MATCH,漏网之鱼");
  config["rule-providers"] = providers;
  config.rules = rules;
  return config;
}
