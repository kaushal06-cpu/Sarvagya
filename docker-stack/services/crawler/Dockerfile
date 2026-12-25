FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir scrapy==2.12.0 redis==5.2.1 psycopg2-binary==2.9.10 opensearch-py==2.8.0
COPY sarvagya_spider.py .
CMD ["scrapy", "runspider", "sarvagya_spider.py"]
