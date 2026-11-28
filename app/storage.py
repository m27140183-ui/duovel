"""Neon Object Storage (S3-mos). AWS_* o'zgaruvchilari `neon deploy` orqali beriladi.
Sozlanmagan bo'lsa rasmlar bazadagi `uploads` jadvalida saqlanadi."""
import asyncio

from .config import env

BUCKET = env("STORAGE_BUCKET") or "uploads"
storage_enabled = bool(env("AWS_ENDPOINT_URL_S3") and env("AWS_ACCESS_KEY_ID") and env("AWS_SECRET_ACCESS_KEY"))

_s3 = None
if storage_enabled:
    import boto3
    from botocore.config import Config

    # Neon path-style manzillashni talab qiladi; endpoint, region va kalitlar AWS_* env'dan olinadi
    _s3 = boto3.client("s3", endpoint_url=env("AWS_ENDPOINT_URL_S3"), region_name=env("AWS_REGION") or "auto",
                       config=Config(s3={"addressing_style": "path"}))


async def put_object(key: str, body: bytes, content_type: str) -> None:
    await asyncio.to_thread(_s3.put_object, Bucket=BUCKET, Key=key, Body=body, ContentType=content_type,
                            CacheControl="public, max-age=31536000, immutable")


async def get_object(key: str) -> tuple[bytes, str] | None:
    def _get():
        try:
            r = _s3.get_object(Bucket=BUCKET, Key=key)
            return r["Body"].read(), r.get("ContentType") or "application/octet-stream"
        except _s3.exceptions.NoSuchKey:
            return None
        except Exception as e:  # noqa: BLE001
            if getattr(e, "response", {}).get("ResponseMetadata", {}).get("HTTPStatusCode") == 404:
                return None
            raise
    return await asyncio.to_thread(_get)
