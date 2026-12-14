"""공공데이터포털 '전국주차장정보표준데이터'(15012896)를 받아
공영 + 무료 주차장만 골라 data/parking.json 으로 저장한다.
주차장 목록이 바뀌지 않았으면 파일을 그대로 둔다 (자동 갱신 시 불필요한 커밋 방지).

실행:  python scripts/build_data.py
       python scripts/build_data.py --offline   (이미 받은 .cache/raw.json 재사용)
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / ".cache" / "raw.json"
OUT = ROOT / "data" / "parking.json"

# 받은 결과가 기존보다 이만큼 이상 줄면 원본 오류로 보고 덮어쓰지 않는다
MIN_RATIO = 0.7

PK = "15012896"
BASE = "https://www.data.go.kr/download"
UA = {"User-Agent": "Mozilla/5.0 (parking-map data build)"}

# 한국 영역 대략 범위 (좌표 오류 제거용)
LAT_RANGE = (33.0, 38.7)
LNG_RANGE = (124.5, 131.9)


def get_json(url: str):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_all():
    header = get_json(f"{BASE}/columList.json?pk={PK}&ext=JSON")
    total = header["totalCount"]
    cols = header["tableVO"]["colNmList"]
    table = header["tableVO"]["svcTableNm"]
    per = 10000
    rows = []
    for page in range(1, -(-total // per) + 1):
        params = [("publicDataPk", PK), ("svcTableNm", table),
                  ("totalCount", total), ("perPage", per), ("page", page)]
        params += [("colNmList", c) for c in cols]
        url = f"{BASE}/standard.json?" + urllib.parse.urlencode(params)
        chunk = get_json(url)
        rows.extend(chunk)
        print(f"  page {page}: {len(chunk)}건 (누적 {len(rows)}/{total})")
        time.sleep(0.5)
    return rows


REGION_PREFIXES = [
    ("서울", "서울"), ("부산", "부산"), ("대구", "대구"), ("인천", "인천"),
    ("광주", "광주·전남"), ("전남광주", "광주·전남"), ("전라남", "광주·전남"), ("전남", "광주·전남"),
    ("대전", "대전"), ("울산", "울산"), ("세종", "세종"), ("경기", "경기"), ("강원", "강원"),
    ("충청북", "충북"), ("충북", "충북"), ("충청남", "충남"), ("충남", "충남"),
    ("전라북", "전북"), ("전북", "전북"), ("경상북", "경북"), ("경북", "경북"),
    ("경상남", "경남"), ("경남", "경남"), ("제주", "제주"),
]


def region_of(*texts):
    for t in texts:
        t = (t or "").strip()
        for prefix, name in sorted(REGION_PREFIXES, key=lambda p: -len(p[0])):
            if t.startswith(prefix):
                return name
    return "기타"


def hhmm(v):
    v = (v or "").strip()
    return v if v else ""


def clean(r):
    try:
        lat = float(r.get("LATITUDE") or 0)
        lng = float(r.get("LONGITUDE") or 0)
    except ValueError:
        return None
    # 위경도가 뒤바뀐 데이터 보정
    if LAT_RANGE[0] <= lng <= LAT_RANGE[1] and LNG_RANGE[0] <= lat <= LNG_RANGE[1]:
        lat, lng = lng, lat
    if not (LAT_RANGE[0] <= lat <= LAT_RANGE[1] and LNG_RANGE[0] <= lng <= LNG_RANGE[1]):
        return None
    addr = (r.get("RDNMADR") or "").strip() or (r.get("LNMADR") or "").strip()
    try:
        spaces = int(float(r.get("PRKCMPRT") or 0))
    except ValueError:
        spaces = 0
    return {
        "id": r.get("PRKPLCE_NO", ""),
        "n": (r.get("PRKPLCE_NM") or "").strip(),
        "r": region_of(addr, r.get("INSTITUTION_NM"), r.get("INSTT_NM")),
        "t": (r.get("PRKPLCE_TYPE") or "").strip(),          # 노상/노외/부설
        "a": addr,
        "s": spaces,
        "d": (r.get("OPER_DAY") or "").strip(),
        "h": [hhmm(r.get("WEEKDAY_OPER_OPEN_HHMM")), hhmm(r.get("WEEKDAY_OPER_COLSE_HHMM")),
              hhmm(r.get("SAT_OPER_OPER_OPEN_HHMM")), hhmm(r.get("SAT_OPER_CLOSE_HHMM")),
              hhmm(r.get("HOLIDAY_OPER_OPEN_HHMM")), hhmm(r.get("HOLIDAY_CLOSE_OPEN_HHMM"))],
        "m": (r.get("SPCMNT") or "").strip(),
        "o": (r.get("INSTITUTION_NM") or r.get("INSTT_NM") or "").strip(),
        "p": (r.get("PHONE_NUMBER") or "").strip(),
        "dis": (r.get("PWDBS_PPK_ZONE_YN") or "").strip() == "Y",
        "ref": (r.get("REFERENCE_DATE") or "").strip(),
        "lat": round(lat, 6),
        "lng": round(lng, 6),
    }


def main():
    if "--offline" in sys.argv and RAW.exists():
        rows = json.loads(RAW.read_text(encoding="utf-8"))
    else:
        print("공공데이터포털에서 전국주차장정보표준데이터를 받는 중…")
        rows = fetch_all()
        RAW.parent.mkdir(parents=True, exist_ok=True)
        RAW.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")

    picked, dropped = [], 0
    for r in rows:
        if (r.get("PRKPLCE_SE") or "").strip() != "공영":
            continue
        if (r.get("PARKINGCHRGE_INFO") or "").strip() != "무료":
            continue
        c = clean(r)
        if c is None:
            dropped += 1
            continue
        picked.append(c)

    picked.sort(key=lambda x: (x["a"], x["id"]))

    if OUT.exists():
        old = json.loads(OUT.read_text(encoding="utf-8"))
        if old.get("items") == picked:
            print(f"변경 없음: {len(picked)}곳 그대로 둠")
            return
        old_n = len(old.get("items", []))
        if old_n and len(picked) < old_n * MIN_RATIO:
            sys.exit(f"받은 주차장 수가 너무 적음 ({len(picked)} < 기존 {old_n}의 {MIN_RATIO:.0%}). 덮어쓰지 않음.")

    meta = {
        "source": "공공데이터포털 전국주차장정보표준데이터 (data.go.kr/data/15012896)",
        "built": time.strftime("%Y-%m-%d"),
        "total_rows": len(rows),
        "count": len(picked),
        "dropped_no_coords": dropped,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"meta": meta, "items": picked}, ensure_ascii=False,
                              separators=(",", ":")), encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
