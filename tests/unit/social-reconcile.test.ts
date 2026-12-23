import { describe, expect, it } from "vitest";
import { channelIdentity, linkKey, reconcileExternal, type PostizChannel } from "@/lib/social-postiz";

const ch = (id: string, name: string, identifier = "instagram-standalone", customer: PostizChannel["customer"] = null): PostizChannel => ({ id, name, identifier, customer });

describe("link comparável", () => {
  it("ignora protocolo, www, parâmetros, âncora e barra final", () => {
    const key = linkKey("https://www.instagram.com/p/DgLqRcfCdFh/");
    for (const same of ["http://instagram.com/p/DgLqRcfCdFh", "https://www.instagram.com/p/DgLqRcfCdFh/?igsh=abc#topo", " https://www.instagram.com/p/DgLqRcfCdFh// "]) expect(linkKey(same)).toBe(key);
    expect(linkKey("https://www.instagram.com/p/DgLqRcfCdFH/")).not.toBe(key); // o código diferencia maiúsculas
  });
  it("no Instagram, /p/, /reel/ e o link com o perfil são o mesmo post; perfil sozinho não é post", () => {
    const key = linkKey("https://www.instagram.com/p/DgLqRcfCdFh/");
    for (const same of ["https://www.instagram.com/reel/DgLqRcfCdFh/", "https://www.instagram.com/reels/DgLqRcfCdFh", "https://www.instagram.com/mecard.app/p/DgLqRcfCdFh/"]) expect(linkKey(same)).toBe(key);
    expect(linkKey("https://www.instagram.com/mecard.app/")).not.toBe(linkKey("https://www.instagram.com/p/mecard.app/"));
  });
  it("no YouTube, o vídeo continua fazendo parte do link", () => {
    expect(linkKey("https://www.youtube.com/watch?v=aaa&t=10")).toBe(linkKey("https://youtube.com/watch?v=aaa"));
    expect(linkKey("https://www.youtube.com/watch?v=aaa")).not.toBe(linkKey("https://www.youtube.com/watch?v=bbb"));
  });
  it.each([
    ["permalink.php", "https://www.facebook.com/permalink.php?story_fbid=111&id=9", "https://www.facebook.com/permalink.php?story_fbid=222&id=9"],
    ["watch", "https://www.facebook.com/watch/?v=111", "https://www.facebook.com/watch/?v=222"],
    ["photo.php", "https://www.facebook.com/photo.php?fbid=111", "https://www.facebook.com/photo.php?fbid=222"],
  ])("no Facebook, o código que vem nos parâmetros diz qual é o post: %s", (_, link, other) => {
    expect(linkKey(link)).not.toBe(linkKey(other));
    expect(linkKey(`${link}&ref=x`)).toBe(linkKey(link));
    expect(linkKey(link.replace("www.", "m."))).toBe(linkKey(link));
  });
  it("m. no começo do endereço não muda o vídeo do YouTube", () => {
    expect(linkKey("https://m.youtube.com/watch?v=aaa")).toBe(linkKey("https://www.youtube.com/watch?v=aaa"));
  });
  it("vazio, texto solto e link sem caminho não identificam post", () => {
    for (const none of [null, undefined, "", "instagram", "https://www.instagram.com/"]) expect(linkKey(none)).toBeNull();
  });
});

describe("conciliação Postiz", () => {
  const channels = [ch("c1", "mecard.app", "instagram-standalone", { id: "93b212db-9b05-4841-a6ba-e0bcc2c70837", name: "Mecard" }), ch("c2", "Barberias", "tiktok"), ch("c3", "Pessoal")];
  it("descobre marca e rede do canal", () => {
    expect(channelIdentity(channels[0])).toEqual({ brand: "mecard", network: "instagram" });
    expect(channelIdentity(channels[1])).toEqual({ brand: "barberias", network: "tiktok" });
    expect(channelIdentity(channels[2])).toBeNull();
  });
  it("traz só posts externos válidos", () => {
    const out = reconcileExternal([
      { id: "a", publishDate: "2026-11-08T23:00:00Z", integration: { id: "c1" }, content: "<p>Oi</p><p>mundo</p>", state: "QUEUE" },
      { id: "b", publishDate: "2026-11-08T23:00:00Z", integration: { id: "c1" } },
      { id: "c", publishDate: "2026-11-08T23:00:00Z", integration: { id: "c2" }, state: "ERROR" },
      { id: "d", publishDate: "2026-11-08T23:00:00Z", integration: { id: "c3" } },
      { id: "e", publishDate: "2026-11-07T23:00:00Z", integrationId: "c2", state: "PUBLISHED", releaseURL: "https://x" },
    ], channels, new Set(["b"]));
    expect(out.map(o => o.id)).toEqual(["postiz:a", "postiz:e"]);
    expect(out[0]).toMatchObject({ brand: "mecard", stage: "agendado", title: "Oi mundo" });
    expect(out[1]).toMatchObject({ brand: "barberias", stage: "publicado", publishedUrl: "https://x" });
  });
});

