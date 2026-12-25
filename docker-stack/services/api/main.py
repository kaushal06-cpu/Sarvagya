"""Sarvagya FastAPI Search Gateway (Docker production blueprint)."""

import os
import time
import json
from typing import Optional
from fastapi import FastAPI, Query, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
import redis.asyncio as redis
from opensearchpy import AsyncOpenSearch

app = FastAPI(title="Sarvagya Search API", version="1.0.0")

ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")]
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

OPENSEARCH_URL = os.getenv("OPENSEARCH_URL", "http://opensearch:9200")
OPENSEARCH_ALIAS = os.getenv("OPENSEARCH_ALIAS", "sarvagya_docs_live")
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")

os_client = AsyncOpenSearch(hosts=[OPENSEARCH_URL], timeout=5)
cache_client = redis.from_url(REDIS_URL, decode_responses=True)


@app.get("/api/health")
async def health():
    cluster = await os_client.cluster.health()
    await cache_client.ping()
    return {"status": "ok", "opensearch": cluster["status"], "alias": OPENSEARCH_ALIAS}


@app.get("/api/search")
async def search(
    q: str = Query("", max_length=200),
    lang: str = Query("all", pattern="^(all|en|hi|gu)$"),
    filetype: str = Query("all", pattern="^(all|html|pdf)$"),
    safe: bool = True,
    page: int = Query(1, ge=1, le=50),
    explain: bool = False,
):
    started = time.perf_counter()
    cache_key = f"srch:{q}:{lang}:{filetype}:{int(safe)}:{page}:{int(explain)}"
    cached = await cache_client.get(cache_key)
    if cached:
        payload = json.loads(cached)
        payload["cached"] = True
        return payload

    filters = [{"term": {"dead": False}}]
    if safe:
        filters.append({"term": {"safe_flag": True}})
    if lang != "all":
        filters.append({"term": {"language": lang}})
    if filetype != "all":
        filters.append({"term": {"file_type": filetype}})

    body = {
        "from": (page - 1) * 10,
        "size": 10,
        "explain": explain,
        "query": {
            "bool": {
                "filter": filters,
                "must": [
                    {
                        "multi_match": {
                            "query": q,
                            "fields": [
                                "title^3.4",
                                "title.hi^3.4",
                                "title.gu^3.4",
                                "headings^2.0",
                                "url.tokens^1.8",
                                "anchor_text^1.5",
                                "body^1.0",
                                "body.hi^1.0",
                                "body.gu^1.0",
                            ],
                        }
                    }
                ]
                if q.strip()
                else [{"match_all": {}}],
                "should": [
                    {"rank_feature": {"field": "pagerank", "boost": 2.2}},
                ],
            }
        },
        "highlight": {
            "fields": {"body": {"fragment_size": 180, "number_of_fragments": 1}}
        },
    }

    resp = await os_client.search(index=OPENSEARCH_ALIAS, body=body)
    latency_ms = round((time.perf_counter() - started) * 1000, 1)
    result = {
        "query": q,
        "totalResults": resp["hits"]["total"]["value"],
        "latencyMs": latency_ms,
        "cached": False,
        "results": [
            {
                "id": h["_id"],
                "score": h["_score"],
                "url": h["_source"]["url"],
                "title": h["_source"]["title"],
                "snippet": (h.get("highlight", {}).get("body") or [h["_source"].get("description", "")])[0],
                "language": h["_source"]["language"],
                "explanation": h.get("_explanation") if explain else None,
            }
            for h in resp["hits"]["hits"]
        ],
    }
    await cache_client.setex(cache_key, 30, json.dumps(result))
    return result


@app.post("/api/admin/reindex")
async def trigger_reindex(new_index: str, authorization: Optional[str] = Header(None)):
    expected = os.getenv("ADMIN_PASSCODE", "")
    if not expected or authorization != f"Bearer {expected}":
        raise HTTPException(status_code=403, detail="Admin authorization required")
    # Atomic alias swap for zero-downtime reindexing
    current = await os_client.indices.get_alias(name=OPENSEARCH_ALIAS)
    actions = [{"remove": {"index": idx, "alias": OPENSEARCH_ALIAS}} for idx in current.keys()]
    actions.append({"add": {"index": new_index, "alias": OPENSEARCH_ALIAS}})
    await os_client.indices.update_aliases(body={"actions": actions})
    return {"alias": OPENSEARCH_ALIAS, "activeIndex": new_index}
