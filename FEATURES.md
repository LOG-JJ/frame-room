# Framer Lightbox 기능 대조표

참고 앱의 브라우저 화면과 공개 페이지에서 확인한 조작을 Frame Room의 사용 흐름에 대응시켰습니다. [Framer Lightbox](https://framer.na1c.workers.dev/)

| 범위 | Frame Room에서 사용할 수 있는 기능 |
| --- | --- |
| 사진 작업 | 예시 3장, 사진 다중 선택, 끌어다 놓기, 읽기 진행 상태, 사진 선택과 삭제, 전체 비우기, 좌우 회전, 촬영 요약, 캔버스 크기, 화면 맞춤과 50~300% 배율 슬라이더, 원본 비교, 누르고 보는 루페 |
| 프레임 | EXIF 프레임 위치(전체 테두리·하단만·사진 위), 전체 및 네 변 테두리, 여백 캔버스, 캔버스 가로·세로 뒤집기, 커스텀 비율, 숫자 직접 입력 및 빠른·정밀 조절, 모드별 저장 비율 8개 |
| 시네마 | Flat 1.85, Univisium 2.00, Scope 2.39, Ultra Panavision 2.76, 별도 캔버스 비율, 크롭 위치 읽기와 드래그, 위·중앙·아래 프리셋, 구도 가이드 |
| 프레임 색 | 색상환, 채도·명도, HEX와 HSL 입력, 인화 소재 6종, 개인 색 6개, 무작위 색, 흰색 초기화, 프리셋 길게 누르기 및 오른쪽 클릭 |
| 캡션 프리셋 | 기본 2줄, 갤러리 분할 4줄, 필름 에지 1줄, 미니멀 1줄, 세리프 캡션 2줄, 시네마 타이틀 2줄, 모드별 켜기·끄기, 초기화, 캡션 영역 확대 미리보기 |
| 캡션 구성 | 최대 6줄 추가·삭제·재정렬, 왼쪽·가운데·오른쪽 배치, 항목 추가·삭제·줄 사이 이동, 직접 입력, 8가지 구분자와 직접 입력, 줄별 크기·굵기·흐림·색 |
| 캡션 메타데이터 | 카메라·제조사·렌즈·35mm 환산 초점거리·실제 초점거리·조리개·셔터·ISO·노출 보정·날짜·시각·파일 이름, EXIF 태그 검색, 사용자 키 등록·수정·삭제 |
| 캡션 로고 | EXIF 브랜드 자동 감지, 브랜드 선택, EXIF 제조사 또는 사용자 이름, 로고 이미지 파일, 원래 색·흑백·캡션 색·직접 지정, 크기·가로·세로 이동, 오른쪽 글 옆 배치와 구분선 |
| 캡션 글꼴 | Barlow, Barlow Condensed, IBM Plex Mono, Instrument Serif, Unbounded, 로컬 글꼴 파일 등록·삭제, Google Fonts 이름·분류 검색과 미리보기, 전체 크기·자간·대문자·자동/사용자 색 |
| 캡션 표기 | 조리개·셔터·ISO 각 3종, 날짜 5종, 없는 값 숨김 또는 `NONE`, 위·아래, 세로 오프셋, 좌우 안쪽 여백 |
| 내보내기 | JPEG·WebP·PNG, PNG 무손실 전환, 품질, 원본·장축·단축·배율과 크기 프리셋, 확대 제한, 예상 용량, EXIF·ICC·투명도 옵션, 단건과 일괄 ZIP |
| 내보내기 큐 | 작업 등록 시 설정 고정, 순차 처리와 진행 상태, 작업 취소, 실패 표시, 기록 삭제와 복원, 지원 기기 공유·저장, ZIP 다운로드 |

Frame Room의 캡션 스튜디오는 작업 화면, 확대 미리보기, 내보내기에 동일한 캔버스 렌더러를 사용합니다. 사진 데이터는 브라우저에서 처리하고, 캡션 설정은 해당 주소의 브라우저 저장소에 보관합니다.

## 확인 결과

- 참조 앱의 6개 캡션 프리셋과 구성·로고·글꼴·표기·EXIF 화면을 직접 열어 확인했습니다.
- Frame Room에서 6개 프리셋, 줄과 항목 이동, 사용자 EXIF 키, 업로드 로고·글꼴, Google Fonts 적용, 설정 복원, 색상과 비율 프리셋, 크롭·루페를 Chrome으로 확인했습니다.
- 생성된 JPEG·PNG·WebP·ZIP을 열어 이미지 크기, EXIF, ICC, 투명도와 ZIP 항목을 검사했습니다. Display P3 JPEG의 색 프로파일과 픽셀도 확인했습니다.
- iPhone 15 화면 에뮬레이션에서는 터치 조작과 큐 취소, 작업 설정 유지, 공유 API에 전달하는 파일과 다운로드 대체 동작을 확인했습니다.

## 로고 출처

- Apple, Fujifilm, Leica, Nikon, Panasonic, Sony 로고는 Simple Icons에 포함된 벡터를 사용합니다. [Simple Icons](https://simpleicons.org/)
- Canon, Hasselblad, Lumix, Olympus, OM System, Pentax, Ricoh는 Wikimedia Commons의 각 파일에 게시된 벡터를 사용합니다. [Canon](https://commons.wikimedia.org/wiki/File:Canon_wordmark.svg) · [Hasselblad](https://commons.wikimedia.org/wiki/File:Hasselblad_logo.svg) · [Lumix](https://commons.wikimedia.org/wiki/File:Lumix_logo.svg) · [Olympus](https://commons.wikimedia.org/wiki/File:Olympus_Corporation_logo.svg) · [OM System](https://commons.wikimedia.org/wiki/File:OMDS_OM-System-Logo.svg) · [Pentax](https://commons.wikimedia.org/wiki/File:Pentax_Logo.svg) · [Ricoh](https://commons.wikimedia.org/wiki/File:Ricoh_logo_2012.svg)
- Google Fonts 목록은 Fontsource의 카탈로그, 글꼴은 Google Fonts에서 가져옵니다. [Fontsource API](https://api.fontsource.org/v1/fonts?type=google) · [Google Fonts](https://fonts.google.com/)
