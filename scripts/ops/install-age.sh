#!/usr/bin/env bash
# OPS-DB백업: 잠금 도구 age를 정해 둔 판으로만 설치한다. 우분투 꾸러미의 age(1.1)는 양자 내성 열쇠(age1pq1…)를 모른다.
# 받은 파일의 SHA-256이 아래 값과 다르면 설치하지 않고 멈춘다. 판을 올릴 때는 두 값을 함께 바꾼다.
set -euo pipefail
version=v1.3.1
sha256=bdc69c09cbdd6cf8b1f333d372a1f58247b3a33146406333e30c0f26e8f51377
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
curl -sSfL --retry 3 --connect-timeout 20 --max-time 120 -o "$dir/age.tar.gz" \
  "https://github.com/FiloSottile/age/releases/download/${version}/age-${version}-linux-amd64.tar.gz"
printf '%s  %s\n' "$sha256" "$dir/age.tar.gz" | sha256sum --check --status || { echo '::error::age 설치 파일이 정해 둔 것과 다릅니다. 설치하지 않았습니다.'; exit 1; }
tar -C "$dir" -xzf "$dir/age.tar.gz" age/age
sudo install -m 0755 "$dir/age/age" /usr/local/bin/age
