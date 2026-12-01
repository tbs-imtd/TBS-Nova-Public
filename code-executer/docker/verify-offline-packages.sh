#!/bin/bash
set -euo pipefail

packages_root="${1:-/pkgs}"
javascript_manifest="${2:-/javascript-packages.txt}"
verification_mode="${3:-full}"

python_version="${PYTHON_VERSION:-3.14.4}"
node_version="${NODE_VERSION:-24.15.0}"
bun_version="${BUN_VERSION:-1.4.2}"
bash_version="${BASH_PACKAGE_VERSION:-5.2.0}"

python_root="${packages_root}/python/${python_version}"
node_root="${packages_root}/node/${node_version}"
bun_root="${packages_root}/bun/${bun_version}"
bash_root="${packages_root}/bash/${bash_version}"

fail() {
    echo "ERROR: offline package verification failed: $*" >&2
    exit 1
}

require_file() {
    [ -f "$1" ] || fail "missing file $1"
}

require_executable() {
    [ -x "$1" ] || fail "missing executable $1"
}

require_file "${packages_root}/.initialized"
require_file "${python_root}/.package-installed"
require_executable "${python_root}/bin/python3"
require_executable "${python_root}/run"
require_file "${node_root}/.package-installed"
require_executable "${node_root}/bin/node"
require_executable "${node_root}/run"
require_file "${bun_root}/.package-installed"
require_executable "${bun_root}/bun"
require_executable "${bun_root}/run"
require_file "${bash_root}/.package-installed"
require_executable "${bash_root}/run"
require_file "$javascript_manifest"

package_count=0
while IFS= read -r package_spec || [ -n "$package_spec" ]; do
    [[ "$package_spec" =~ ^[[:space:]]*(#|$) ]] && continue

    package_name="${package_spec%@*}"
    package_version="${package_spec##*@}"
    [ -n "$package_name" ] || fail "invalid JavaScript package spec '$package_spec'"
    [ "$package_name" != "$package_version" ] || fail "JavaScript package '$package_spec' is not version-pinned"

    for runtime_root in "$node_root" "$bun_root"; do
        package_json="${runtime_root}/node_modules/${package_name}/package.json"
        require_file "$package_json"
        grep -F "\"version\": \"${package_version}\"" "$package_json" >/dev/null \
            || fail "${package_name}@${package_version} is not installed under ${runtime_root}"
    done
    package_count=$((package_count + 1))
done < "$javascript_manifest"

[ "$package_count" -gt 0 ] || fail "JavaScript package manifest is empty"

if [ "$verification_mode" = "full" ]; then
    "${python_root}/bin/python3" -c \
        'import folium, geopandas, gpxpy, osmnx, pyogrio, pyproj, rasterio, rioxarray, PIL, PyPDF2, chdb, docx, markitdown, matplotlib, numpy, openpyxl, pandas, pdfminer, plotly, pptx, reportlab, seaborn, statsmodels, xlsxwriter'
    NODE_PATH="${node_root}/node_modules" "${node_root}/bin/node" -e \
        'require("exceljs"); require("lodash"); require("pdf-lib"); require("pptxgenjs"); require("zod");'
    NODE_PATH="${bun_root}/node_modules" "${bun_root}/bun" -e \
        'require("exceljs"); require("lodash"); require("pdf-lib"); require("pptxgenjs"); require("zod");'
elif [ "$verification_mode" != "structural" ]; then
    fail "unknown verification mode '$verification_mode'"
fi

echo "Verified offline runtimes and ${package_count} JavaScript packages in ${packages_root}."
