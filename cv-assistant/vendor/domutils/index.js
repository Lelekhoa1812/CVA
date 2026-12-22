// cheerio 1.2 needs domutils 3, which has denial-of-service advisories (GHSA-42h4-gpjh-8xhf and others) fixed only in 4.1.
// Version 4 no longer passes on these type checks from domhandler, so they are added back here.
export * from "domutils-patched";
export { hasChildren, isCDATA, isComment, isDocument, isTag, isText } from "domhandler";
