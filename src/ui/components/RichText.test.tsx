import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichText } from "./RichText";

const html = (text: string) => renderToStaticMarkup(createElement(RichText, { text }));

describe("RichText", () => {
  it("italicizes *actions* and bolds **emphasis**", () => {
    expect(html('*She waits.* "Well?" **Now.**')).toBe('<em>She waits.</em> &quot;Well?&quot; <strong>Now.</strong>');
  });
  it("leaves stray asterisks and HTML as plain text", () => {
    expect(html("5 * 3 <b>x</b>")).toBe("5 * 3 &lt;b&gt;x&lt;/b&gt;");
    expect(html("*unclosed\nline*")).toBe("*unclosed\nline*");
  });
});
