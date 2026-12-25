"""Sarvagya Scrapy Spider with SSRF IP validation, canonical/noindex handling, and SimHash."""

import hashlib
import ipaddress
import socket
from urllib.parse import urlparse
import scrapy


def is_safe_public_url(raw_url: str) -> bool:
    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False
    if parsed.hostname.lower() in ("localhost", "metadata.google.internal"):
        return False
    try:
        for info in socket.getaddrinfo(parsed.hostname, None):
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                return False
    except OSError:
        return False
    return True


def compute_simhash(text: str) -> str:
    weights = [0] * 64
    for token in text.lower().split():
        h = int.from_bytes(hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest(), "big")
        for bit in range(64):
            weights[bit] += 1 if (h >> bit) & 1 else -1
    fp = 0
    for bit, w in enumerate(weights):
        if w > 0:
            fp |= 1 << bit
    return f"{fp:016x}"


class SarvagyaSpider(scrapy.Spider):
    name = "sarvagya"
    custom_settings = {
        "USER_AGENT": "SarvagyaBot/1.0 (+https://example.org/bot)",
        "ROBOTSTXT_OBEY": True,
        "DOWNLOAD_DELAY": 1.2,
        "AUTOTHROTTLE_ENABLED": True,
        "RETRY_TIMES": 2,
        "DOWNLOAD_TIMEOUT": 10,
        "DOWNLOAD_MAXSIZE": 2 * 1024 * 1024,
        "REDIRECT_MAX_TIMES": 5,
    }

    def __init__(self, seeds: str = "", *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.start_urls = [u.strip() for u in seeds.split(",") if u.strip() and is_safe_public_url(u.strip())]

    def parse(self, response):
        if not is_safe_public_url(response.url):
            return
        robots_meta = (response.css('meta[name="robots"]::attr(content)').get() or "").lower()
        if "noindex" in robots_meta:
            return

        title = (response.css("title::text").get() or "").strip()
        description = (response.css('meta[name="description"]::attr(content)').get() or "").strip()
        headings = [h.strip() for h in response.css("h1::text, h2::text, h3::text").getall() if h.strip()][:12]
        body = " ".join(response.css("main ::text, article ::text, body ::text").getall())
        body_clean = " ".join(body.split())[:8000]
        canonical = response.css('link[rel="canonical"]::attr(href)').get() or response.url

        yield {
            "url": response.url,
            "canonical_url": response.urljoin(canonical),
            "title": title,
            "description": description,
            "headings": headings,
            "body": body_clean,
            "content_hash": hashlib.sha256(body_clean.encode("utf-8")).hexdigest(),
            "simhash": compute_simhash(f"{title} {body_clean}"),
        }

        if "nofollow" not in robots_meta:
            for href in response.css("a::attr(href)").getall()[:25]:
                next_url = response.urljoin(href)
                if is_safe_public_url(next_url):
                    yield scrapy.Request(next_url, callback=self.parse)
