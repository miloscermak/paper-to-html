"""Vytáhne bibliografické metatagy, nadpisy a text z veřejného HTML."""
import json
import sys
from html.parser import HTMLParser


class StudyParser(HTMLParser):
    ignored = {"script", "style", "template", "noscript", "nav", "aside", "footer", "svg"}
    void = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
            "meta", "param", "source", "track", "wbr"}
    headings = {"h1", "h2", "h3", "h4", "h5", "h6"}
    blocks = headings | {"div", "p", "pre", "section", "li", "caption", "tr", "figcaption", "br"}

    def __init__(self):
        super().__init__()
        self.stack = []
        self.metadata = {}
        self.sections = {"article": [], "main": []}
        self.zone = ""
        self.title = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta":
            name = (attrs.get("name") or attrs.get("property") or "").lower()
            if name.startswith("citation_") and attrs.get("content"):
                self.metadata.setdefault(name, []).append(attrs["content"])
        previous_zone = self.zone
        if tag == "article" or attrs.get("itemprop") == "articleBody":
            self.zone = "article"
        elif (tag == "main" or attrs.get("role") == "main") and not self.zone:
            self.zone = "main"
        hidden = tag in self.ignored or "hidden" in attrs or attrs.get("aria-hidden") == "true"
        if tag not in self.void:
            self.stack.append((tag, previous_zone, hidden or self.hidden()))
        if self.zone and not self.hidden():
            if tag in self.headings:
                self.title = []
            elif tag in self.blocks:
                self.add("\n")
            elif tag in {"td", "th"}:
                self.add("  |  ")

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            name, previous_zone, _ = self.stack[index]
            if tag != name:
                continue
            if self.zone and not self.hidden():
                if tag in self.headings and self.title is not None:
                    title = " ".join("".join(self.title).split())
                    self.sections[self.zone].append([title, [title, "\n"]])
                    self.title = None
                elif tag in self.blocks:
                    self.add("\n")
            self.zone = previous_zone
            del self.stack[index:]
            break

    def hidden(self):
        return bool(self.stack and self.stack[-1][2])

    def handle_data(self, data):
        if self.zone and not self.hidden():
            if self.title is not None:
                self.title.append(data)
            else:
                self.add(data)

    def add(self, data):
        sections = self.sections[self.zone]
        if not sections:
            sections.append(["", []])
        sections[-1][1].append(data)

    def result(self):
        sections = {}
        for zone, parts in self.sections.items():
            sections[zone] = [{"label": label, "text": "".join(text).strip()} for label, text in parts
                              if "".join(text).strip()]
        return {"metadata": self.metadata, "sections": sections}


parser = StudyParser()
parser.feed(sys.stdin.buffer.read().decode("utf-8", errors="replace"))
parser.close()
print(json.dumps(parser.result(), ensure_ascii=True))
