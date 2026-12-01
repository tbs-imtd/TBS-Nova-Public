#!/usr/bin/env python3
"""Normalize a pgvector collection to a single embedding dimension.

This script is intended for environments where a collection contains vectors
from multiple embedding models, e.g. 1536-dim OpenAI rows mixed with 384-dim
HuggingFace rows.

By default it runs in dry-run mode and only reports what would be deleted.
Pass --apply to actually delete rows whose vector dimension does not match the
target dimension.
"""

from __future__ import annotations

import argparse
import os
import sys
from collections import Counter

import psycopg2
from dotenv import load_dotenv


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Normalize a pgvector collection to one embedding dimension."
    )
    parser.add_argument(
        "--env-file",
        default=".env",
        help="Path to dotenv file to load before connecting (default: .env).",
    )
    parser.add_argument(
        "--collection",
        required=True,
        help="Collection name in langchain_pg_collection, e.g. librechat.",
    )
    parser.add_argument(
        "--target-dims",
        type=int,
        help="Dimension to keep, e.g. 384. Required when collection is mixed.",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Actually delete rows not matching --target-dims.",
    )
    return parser.parse_args()


def build_dsn() -> str:
    use_socket = os.getenv("POSTGRES_USE_UNIX_SOCKET", "False").lower() == "true"
    user = os.getenv("POSTGRES_USER", "myuser").strip('"')
    password = os.getenv("POSTGRES_PASSWORD", "mypassword").strip('"')
    db_name = os.getenv("POSTGRES_DB", "mydatabase").strip('"')
    host = os.getenv("DB_HOST", "db").strip('"')
    port = os.getenv("DB_PORT", "5432").strip('"')

    if use_socket:
        return f"dbname={db_name} user={user} password={password} host={host}"
    return (
        f"dbname={db_name} user={user} password={password} host={host} port={port}"
    )


def fetch_dimension_summary(cur, collection: str) -> list[tuple[int, int]]:
    cur.execute(
        """
        SELECT vector_dims(e.embedding) AS dims, COUNT(*) AS rows
        FROM langchain_pg_embedding e
        JOIN langchain_pg_collection c ON e.collection_id = c.uuid
        WHERE c.name = %s
        GROUP BY vector_dims(e.embedding)
        ORDER BY dims
        """,
        (collection,),
    )
    return cur.fetchall()


def fetch_file_summary(cur, collection: str) -> list[tuple[str | None, int, int, str | None]]:
    cur.execute(
        """
        SELECT
            e.cmetadata->>'file_id' AS file_id,
            vector_dims(e.embedding) AS dims,
            COUNT(*) AS chunks,
            MAX(e.cmetadata->>'source') AS source
        FROM langchain_pg_embedding e
        JOIN langchain_pg_collection c ON e.collection_id = c.uuid
        WHERE c.name = %s
        GROUP BY e.cmetadata->>'file_id', vector_dims(e.embedding)
        ORDER BY file_id NULLS FIRST, dims
        """,
        (collection,),
    )
    return cur.fetchall()


def infer_target_dims(summary: list[tuple[int, int]]) -> int | None:
    if not summary:
        return None
    if len(summary) == 1:
        return summary[0][0]

    counts = Counter()
    for dims, rows in summary:
        counts[dims] = rows
    return counts.most_common(1)[0][0]


def print_dimension_summary(summary: list[tuple[int, int]]) -> None:
    print("Dimension summary:")
    for dims, rows in summary:
        print(f"  dims={dims}: rows={rows}")


def print_deletion_plan(
    rows: list[tuple[str | None, int, int, str | None]], target_dims: int
) -> int:
    total_rows = 0
    print("\nRows outside target dimension:")
    for file_id, dims, chunks, source in rows:
        if dims == target_dims:
            continue
        total_rows += chunks
        print(
            f"  file_id={file_id or '<null>'} dims={dims} chunks={chunks} "
            f"source={source or '<unknown>'}"
        )
    print(f"\nTotal rows to delete: {total_rows}")
    return total_rows


def delete_non_target_rows(cur, collection: str, target_dims: int) -> int:
    cur.execute(
        """
        DELETE FROM langchain_pg_embedding e
        USING langchain_pg_collection c
        WHERE e.collection_id = c.uuid
          AND c.name = %s
          AND vector_dims(e.embedding) <> %s
        """,
        (collection, target_dims),
    )
    return cur.rowcount


def main() -> int:
    args = parse_args()

    if os.path.exists(args.env_file):
        load_dotenv(dotenv_path=args.env_file, override=False)

    dsn = build_dsn()

    try:
        conn = psycopg2.connect(dsn)
    except Exception as exc:
        print(f"Failed to connect to Postgres: {exc}", file=sys.stderr)
        return 1

    try:
        with conn:
            with conn.cursor() as cur:
                summary = fetch_dimension_summary(cur, args.collection)
                if not summary:
                    print(f"No rows found for collection '{args.collection}'.")
                    return 0

                print(f"Collection: {args.collection}")
                print_dimension_summary(summary)

                target_dims = args.target_dims
                inferred_dims = infer_target_dims(summary)
                if target_dims is None:
                    if len(summary) > 1:
                        print(
                            "\nCollection is mixed. Re-run with --target-dims "
                            f"(suggested: {inferred_dims}).",
                            file=sys.stderr,
                        )
                        return 2
                    target_dims = inferred_dims

                assert target_dims is not None
                print(f"\nTarget dimension: {target_dims}")

                file_summary = fetch_file_summary(cur, args.collection)
                rows_to_delete = print_deletion_plan(file_summary, target_dims)
                if rows_to_delete == 0:
                    print("\nCollection is already normalized.")
                    return 0

                if not args.apply:
                    print(
                        "\nDry run only. Re-run with --apply to delete non-target rows."
                    )
                    return 0

                deleted = delete_non_target_rows(cur, args.collection, target_dims)
                print(f"\nDeleted rows: {deleted}")

        with conn:
            with conn.cursor() as cur:
                final_summary = fetch_dimension_summary(cur, args.collection)
                print("\nFinal dimension summary:")
                for dims, rows in final_summary:
                    print(f"  dims={dims}: rows={rows}")
    finally:
        conn.close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
