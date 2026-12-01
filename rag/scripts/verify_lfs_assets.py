from pathlib import Path


LFS_POINTER_PREFIX = b"version https://git-lfs.github.com/spec/v1"

REQUIRED_ASSETS = [
    ("embedding_models/all-MiniLM-L6-v2/model.safetensors", 1_000_000),
    (
        "models/nlp/_spacy_pkgs/en_core_web_lg/en_core_web_lg-3.8.0/vocab/vectors",
        1_000_000,
    ),
    (
        "models/nlp/_spacy_pkgs/fr_core_news_lg/fr_core_news_lg-3.8.0/vocab/vectors",
        1_000_000,
    ),
]


def main() -> None:
    repo_root = Path(__file__).resolve().parents[1]
    errors = []

    for relative_path, min_size in REQUIRED_ASSETS:
        path = repo_root / relative_path
        if not path.exists():
            errors.append(f"{relative_path} is missing")
            continue

        size = path.stat().st_size
        with path.open("rb") as asset:
            head = asset.read(len(LFS_POINTER_PREFIX))

        if head == LFS_POINTER_PREFIX:
            errors.append(
                f"{relative_path} is a Git LFS pointer; run git lfs pull before building"
            )
        elif size < min_size:
            errors.append(
                f"{relative_path} is unexpectedly small ({size} bytes); expected an LFS asset"
            )

    if errors:
        raise SystemExit("Invalid LFS assets:\n- " + "\n- ".join(errors))

    print("Verified Git LFS assets are hydrated.")


if __name__ == "__main__":
    main()
