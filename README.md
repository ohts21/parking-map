# 무료주차 지도 — 전국 무료 공영주차장

**▶ 바로 쓰기: https://ohts21.github.io/parking-map/**

전국 무료 공영주차장 12,926곳을 지도에서 찾아보는 웹앱입니다.
공공데이터포털 [전국주차장정보표준데이터](https://www.data.go.kr/data/15012896/standard.do)에서
`주차장구분 = 공영`, `요금정보 = 무료`이고 좌표가 있는 곳만 골랐습니다.

## 기능

- 전국 지도와 마커 묶음(클러스터), 화면 안 주차장을 가까운 순으로 보여 주는 목록
- 이름·주소 검색, 시·도 필터, 유형(노외/노상/부설), 24시간, 장애인구역 필터
- 내 위치 찾기, 카카오 길찾기 / 네이버 지도 바로가기, 주소 복사
- 휴대폰에서는 아래에서 올라오는 목록 화면

## 로컬에서 실행

```powershell
python -m http.server 5173
```

이 폴더에서 실행한 뒤 http://localhost:5173 을 엽니다.
(`index.html`을 파일로 바로 열면 데이터를 불러오지 못합니다.)

## 파일

| 파일 | 내용 |
| --- | --- |
| `index.html`, `style.css`, `app.js` | 앱 화면과 동작 ([Leaflet](https://leafletjs.com) + OpenStreetMap) |
| `data/parking.json` | 무료 공영주차장 데이터 (데이터 기준일은 앱 아래쪽에 표시) |
| `scripts/build_data.py` | 공공데이터포털에서 받아 `data/parking.json`을 만드는 스크립트 |
| `.github/workflows/update-data.yml` | 데이터 자동 갱신 |

## 데이터 자동 갱신

GitHub Actions가 **매주 월요일 오전 6시(한국 시간)** 에 원본을 받아 봅니다.
주차장 목록이 바뀌었을 때만 `data/parking.json`을 커밋하고, 1~2분 뒤 사이트에 반영됩니다.
받은 주차장 수가 기존보다 30% 넘게 줄면 원본 오류로 보고 덮어쓰지 않습니다.

- 지금 바로 갱신: 저장소의 **Actions → 주차장 데이터 자동 갱신 → Run workflow**
- 직접 실행: `python scripts/build_data.py`
- GitHub는 저장소에 60일 동안 커밋이 없으면 예약 실행을 멈춥니다. 멈추면 Actions 화면에서 다시 켜 주세요.

## 주의

- 요금과 운영 여부는 현장에서 바뀌었을 수 있습니다. 주차하기 전에 안내판을 꼭 확인하세요.
- 지도 그림은 OpenStreetMap 무료 서버를 씁니다. 이용자가 많아지면 다른 지도 서비스로 바꿔야 합니다.

자료 출처: 공공데이터포털(data.go.kr), 지방자치단체 · 지도 © OpenStreetMap contributors
