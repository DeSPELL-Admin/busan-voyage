# 라이브 데모 배포 (GCP)

예선 제출 양식의 「라이브 데모 URL(심사 기간 중 접근 가능한 동작 URL)」을 위한 배포 순서다.
**배포와 GCP 리소스 만들기는 사람이 한다.** 아래 명령을 붙여 넣으면 되고, `<…>` 자리와 대문자 변수만 바꾼다. 비밀값은 문서·대화·커밋에 넣지 않고 VM 안의 env 파일에만 둔다.

- 모양: Compute Engine VM 한 대 + `infra/docker-compose.yml`(db · server · web · caddy). caddy가 80/443을 받아 `/api/*`는 server, 나머지는 web으로 보내고, 도메인이 있으면 HTTPS 인증서를 자동으로 받는다.
- 로컬 확인(2026-12-06, DES-937): 같은 compose를 빈 포트로 띄워 `/api/health` → `{"ok":true,"db":"up"}`, 첫 화면 200, 지도 WebSocket(`/api/ws`) 연결, 페이지 오류 0을 봤다. 컨테이너 메모리는 db 128MiB, server 29MiB, web 45MiB, caddy 20MiB였다.

## 0. 먼저 정할 것: 공개 URL을 어떤 모드로 빌드하나

| | 데모 모드 (기본안) | 체인 모드 |
|---|---|---|
| 빌드 값 | `NEXT_PUBLIC_*` 모두 비움 | `NEXT_PUBLIC_LEASE_SOURCE=chain`, `NEXT_PUBLIC_LEASE_ASSET=<리스 3 주소>`, `NEXT_PUBLIC_SOLANA_CLUSTER=devnet` |
| 심사위원이 할 수 있는 것 | 지갑 확장이 없어도 「지갑 없이 체험하기」(브라우저 안 임시 주소, DES-975)로 연결해 청약 → 배당 → Reserve 화면을 끝까지 눌러 본다(거래는 보내지 않음, 투자자 화면 머리글에 「데모 모드」, 지갑 칩에 「체험」, 새로고침하면 처음부터) | 영상에서 기록한 devnet 회차·Reserve를 그대로 보고 탐색기 링크로 확인한다. 청약은 화이트리스트와 「첫 회차 뒤 청약 마감」 때문에 눌러 볼 수 없다. 「지갑 없이 체험하기」는 없다 |
| 체인 증거 | 영상과 README의 거래 링크 | 화면 자체 |

기본안은 **데모 모드**다. 심사위원 대부분은 devnet 지갑이 없어서 눌러 볼 수 있는 쪽이 「동작 URL」에 가깝다. 바꾸려면 env 파일의 세 값을 채우고 `up --build`만 다시 하면 된다(5절).

## 1. 준비 (사람의 기계)

- gcloud CLI 로그인: `gcloud auth login`
- 결제가 연결된 GCP 프로젝트. 아래 변수를 한 번 정해 두고 같은 터미널에서 이어 친다.

```bash
PROJECT=<프로젝트 ID>
REGION=asia-northeast3          # 서울. 다른 곳이면 바꾼다
ZONE=asia-northeast3-a
VM=busan-voyage

gcloud config set project $PROJECT
gcloud services enable compute.googleapis.com
```

## 2. 고정 IP, 방화벽, VM (GCP 리소스 3개)

```bash
# 1) 고정 외부 IP (VM을 다시 켜도 주소가 바뀌지 않게)
gcloud compute addresses create bv-ip --region $REGION
IP=$(gcloud compute addresses describe bv-ip --region $REGION --format='value(address)'); echo $IP

# 2) 방화벽: TCP 80·443만 연다(compose가 caddy의 UDP 443을 열지 않아 HTTP/3는 쓰지 않는다). SSH는 기본 네트워크의 default-allow-ssh를 쓴다
gcloud compute firewall-rules create bv-web \
  --network default --direction INGRESS --source-ranges 0.0.0.0/0 \
  --allow tcp:80,tcp:443 --target-tags bv-web

# 3) VM: e2-medium(2 vCPU 공유, 4GB). 웹 이미지(next build)를 VM 안에서 빌드하므로 e2-small(2GB)보다 크게 둔다
gcloud compute instances create $VM --zone $ZONE \
  --machine-type e2-medium \
  --image-family debian-12 --image-project debian-cloud \
  --boot-disk-size 20GB --boot-disk-type pd-balanced \
  --address $IP --tags bv-web
```

## 3. VM에 Docker 설치와 스왑

```bash
gcloud compute ssh $VM --zone $ZONE --command '
  curl -fsSL https://get.docker.com | sudo sh &&
  sudo usermod -aG docker $USER &&
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile &&
  echo "/swapfile none swap sw 0 0" | sudo tee -a /etc/fstab &&
  docker --version'
```

- get.docker.com 스크립트는 Docker Engine과 compose 플러그인을 깔고 부팅 때 docker를 켜 둔다(`systemctl is-enabled docker` → `enabled`).
- 스왑 2GB는 빌드 중 메모리가 모자랄 때를 위한 것이다.

## 4. 코드 올리기

VM에 GitHub 자격 증명을 두지 않고 커밋 하나를 묶어 보낸다. 사람의 기계, 레포 루트에서:

```bash
git fetch origin
git archive --format=tar.gz -o /tmp/busan-voyage.tgz origin/main      # 올릴 커밋. 필요하면 origin/main 대신 커밋 SHA
gcloud compute scp /tmp/busan-voyage.tgz $VM:~ --zone $ZONE
gcloud compute ssh $VM --zone $ZONE --command 'mkdir -p ~/busan-voyage && tar xzf ~/busan-voyage.tgz -C ~/busan-voyage && ls ~/busan-voyage/infra'
```

## 5. env 파일 만들기 (VM 안)

```bash
gcloud compute ssh $VM --zone $ZONE
# 여기부터 VM 안
cd ~/busan-voyage
cp .env.example .env && chmod 600 .env
openssl rand -hex 24      # POSTGRES_PASSWORD용 (화면에서 바로 env 파일에 옮기고 다른 곳에 붙여 넣지 않는다)
openssl rand -hex 24      # REPLAY_CONTROL_TOKEN용 (발표자 기계의 토큰 파일에도 같은 값을 둔다)
nano .env
```

`.env`에서 채우거나 확인할 값(이름만 적는다. 전체 목록과 설명은 7절):

```
POSTGRES_PASSWORD=<위에서 만든 값>
REPLAY_CONTROL_TOKEN=<위에서 만든 값>
REPLAY_SPEED=600                 # 권장: 한 바퀴 약 14분이라 들어온 사람이 배가 움직이고 ECA에 드나드는 것을 본다
SITE_ADDRESS=<도메인>            # 6절에서 고른 값. 도메인이 없으면 :80
# 체인 모드일 때만(0절):
# NEXT_PUBLIC_LEASE_SOURCE=chain
# NEXT_PUBLIC_LEASE_ASSET=<리스 3 leaseAsset>
# NEXT_PUBLIC_SOLANA_CLUSTER=devnet
```

`REPLAY_TRUST_LOOPBACK`은 비워 둔다(caddy 뒤에서는 모든 요청이 같은 망에서 온 것처럼 보인다). compose가 넘기지도 않는다.

## 6. 도메인: 셋 중 하나

| 선택 | `SITE_ADDRESS` | 주소 | HTTPS | 비고 |
|---|---|---|---|---|
| A. 자기 도메인 (가장 확실) | `demo.<도메인>` | `https://demo.<도메인>` | caddy가 자동 발급 | DNS에 A 레코드 `demo` → `$IP`를 먼저 걸고, 퍼진 뒤(`dig +short demo.<도메인>`이 `$IP`) 띄운다 |
| B. sslip.io (도메인 없을 때 기본) | `<IP의 점을 대시로>.sslip.io` 예: `34-64-10-20.sslip.io` | `https://34-64-10-20.sslip.io` | caddy가 발급을 시도한다 | 이름이 그 IP로 풀리는 무료 와일드카드 DNS다. 발급이 될 것으로 보지만 이 문서를 쓸 때 실제 발급은 확인하지 못했다. 실패하면 caddy 로그에 남고 A나 C로 간다 |
| C. IP와 HTTP만 | `:80` | `http://$IP` | 없음 | 바로 된다. 브라우저가 「안전하지 않음」을 띄우고, 지갑 확장은 http 사이트에서 막힐 수 있다(데모 모드는 지갑이 필요 없다) |

## 7. 띄우기와 확인 (VM 안)

```bash
cd ~/busan-voyage
docker compose --env-file .env -f infra/docker-compose.yml up --build -d    # 첫 빌드 수 분
docker compose --env-file .env -f infra/docker-compose.yml ps              # db(healthy) · server · web · caddy 모두 running
docker compose --env-file .env -f infra/docker-compose.yml logs --tail 30 caddy   # 인증서 받기 오류가 없는지
```

사람의 기계에서:

```bash
curl -s https://<사이트 주소>/api/health           # {"ok":true,"db":"up"}
curl -s https://<사이트 주소>/api/replay           # speed 600, loop true
REPLAY_API=https://<사이트 주소> node scripts/replay-speed.mjs                     # 지금 상태(토큰 필요 없음)
REPLAY_API=https://<사이트 주소> node --env-file=<토큰 파일> scripts/replay-speed.mjs 600 --restart   # 조작(토큰 필요)
```

브라우저로 열어 지도에 배 두 척이 뜨고 시계 아래 「예시 항적 · 실제 AIS 아님」이 보이면 된다. 데모 모드는 청약·배당·Reserve 화면 머리글에 「데모 모드」 알약이 있고, 체인 모드는 없다(지도 알약은 둘 다 「devnet · 지갑 연결 전」).

- 웹 빌드가 `next/font/google` 글꼴 받기에서 멈추면(DES-876에서 두 번 있었다) 같은 명령을 다시 친다. 빌드하는 기계가 외부(fonts.gstatic.com)에 닿아야 한다.

## 8. 고칠 때, 끌 때

```bash
# 새 커밋으로 바꾸기: 4절을 다시 한 뒤 VM 안에서
cd ~/busan-voyage && docker compose --env-file .env -f infra/docker-compose.yml up --build -d
# (4절의 tar는 덮어쓰기만 하고, 지워진 파일은 남는다. 깨끗이 하려면 ~/busan-voyage를 .env만 남기고 지운 뒤 푼다)

# 심사가 끝나면(데모데이 12/15 뒤) 지운다. 지우기 전에 사람이 한 번 더 본다
gcloud compute instances delete $VM --zone $ZONE
gcloud compute addresses delete bv-ip --region $REGION
gcloud compute firewall-rules delete bv-web
```

---

## 환경변수

값은 적지 않는다. 「VM env 파일」은 VM의 `~/busan-voyage/.env`(compose가 `--env-file`로 읽음)다. 서버는 이 가운데 `PORT`, `DATABASE_URL`, `REPLAY_*`, `DATA_DIR`만 읽는다(`apps/server/src/index.ts`, `config.ts`, `load.ts`, `db.ts`, `paths.ts`. `AISSTREAM_API_KEY`는 녹화기 `ais/recorder.ts`만).

| 이름 | 어디 | 꼭 필요한가 | 값 출처 / 비우면 |
|---|---|---|---|
| `POSTGRES_USER` | VM env 파일 → db·server | 아니요 | 비우면 `voyage` |
| `POSTGRES_PASSWORD` | VM env 파일 → db·server | **예**(공개 VM) | `openssl rand -hex 24`. 비우면 `voyage-local`(로컬용). db 포트는 밖으로 열지 않지만 기본값으로 두지 않는다. 처음 띄운 뒤 바꾸면 db 볼륨에 옛 비밀번호가 남아 server가 못 붙는다(그때는 `down -v`로 db를 새로) |
| `POSTGRES_DB` | VM env 파일 → db·server | 아니요 | 비우면 `voyage` |
| `REPLAY_SPEED` | VM env 파일 → server | 아니요 | 권장 `600`. 비우면 60(한 바퀴 137분) |
| `REPLAY_LOOP` | VM env 파일 → server | 아니요 | 비우면 반복. `0`이면 끝에서 멈춘다 |
| `REPLAY_TICK_MS` | VM env 파일 → server | 아니요 | 비우면 1000(WS 갱신 주기, 최소 100) |
| `REPLAY_FILE` | VM env 파일 → server | 아니요 | 비우면 이미지 안 샘플 `data/ais-replay/sample.ndjson` |
| `REPLAY_CONTROL_TOKEN` | VM env 파일 → server, 발표자 기계 토큰 파일 | 발표 중 배속을 바꿀 때만 | `openssl rand -hex 24`. 비우면 `POST /api/replay`를 모두 거절한다(보기만 됨) |
| `REPLAY_API` | 발표자 기계 | 원격 조작 때 | `https://<사이트 주소>` |
| `SITE_ADDRESS` | VM env 파일 → caddy | **예** | 6절. 비우면 `:80`(HTTP만) |
| `HTTP_PORT` `HTTPS_PORT` | VM env 파일 → caddy 포트 | 아니요 | 비우면 80·443. VM에서는 그대로 둔다(인증서 발급에 80·443이 필요) |
| `NEXT_PUBLIC_LEASE_SOURCE` | VM env 파일 → web **빌드 인자** | 체인 모드만 | `chain`. 비우면 데모 모드 |
| `NEXT_PUBLIC_LEASE_ASSET` | VM env 파일 → web 빌드 인자 | 체인 모드만 | `anchor migrate` 출력의 `leaseAsset`(DEMO-SCRIPT 3절 4) |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | VM env 파일 → web 빌드 인자 | 아니요 | `devnet`. 비우면 devnet |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | VM env 파일 → web 빌드 인자 | 아니요 | 비우면 망 공용 RPC. 번들에 들어가 누구나 보므로 키가 붙은 RPC 주소는 넣지 않는다. 메인넷 주소는 웹이 거절한다 |
| `NEXT_PUBLIC_API_BASE` | VM env 파일 → web 빌드 인자 | 아니요 | 비우면 같은 출처 `/api`(caddy). 그대로 둔다 |
| `NEXT_PUBLIC_REPLAY_CONTROLS` | VM env 파일 → web 빌드 인자 | 아니요 | 비우면 배포 빌드에서 배속 단추를 감춘다(멈춤·재생만). 그대로 둔다 |
| `AISSTREAM_API_KEY` | VM env 파일 → server | 아니요 | 녹화기만 쓴다. 배포에서는 비운다 |
| `SOLANA_CLUSTER` `SOLANA_RPC_URL` `ORACLE_KEYPAIR_PATH` | VM env 파일 → server | 아니요 | compose가 넘기지만 지금 서버 코드는 읽지 않는다. **운영자·오라클 키를 VM에 두지 않는다**(입금은 운영자 브라우저 지갑이 서명) |

- `NEXT_PUBLIC_*`는 **빌드 시점**에 번들에 들어간다: `infra/docker-compose.yml`의 `web.build.args` → `infra/Dockerfile.web`의 `ARG` → `next build`. 컨테이너를 다시 띄우는 것만으로는 바뀌지 않고, 값을 바꾸면 `up --build`로 다시 빌드한다. 빈 값은 Dockerfile이 지워서 웹 기본값을 쓴다.
- `.env.example`의 `DATABASE_URL`, `PORT`, `API_ORIGIN`, `REPLAY_TRUST_LOOPBACK`는 compose 배포에서 쓰지 않는다(compose가 `DATABASE_URL`·`PORT`를 직접 만들고, 나머지는 로컬 개발용).
- `.dockerignore`가 레포 어디의 env 파일도 빌드 맥락에 넣지 않는다(예시 파일만). VM의 `.env` 값은 compose 보간으로만 들어간다.

## 심사 기간 동안 켜 두기

### 비용 (대략, 2026-12 기준. 정확한 값은 GCP 가격 계산기로 본다)

| 항목 | 단가(서울, 대략) | 12/7 ~ 12/16 (10일) |
|---|---|---|
| e2-medium VM | 시간당 약 $0.043 (제3자 표 기준, 공식 표로 확인 필요) | 약 $10 |
| 고정 외부 IP(VM에 붙어 있는 동안) | 시간당 약 $0.005 | 약 $1.2 |
| 20GB pd-balanced 디스크 | 월 약 $2~3 | 약 $1 |
| 나가는 트래픽 | 페이지 첫 로드 수 MB, 심사위원 수십 명 | $1 안쪽 |
| **합계** | | **약 $13 ~ 15** |

e2-small(2GB)로 줄이면 VM 비용이 절반쯤이지만, VM 안에서 `next build`가 메모리 부족으로 멈출 수 있다. 줄이려면 빌드를 마친 뒤 VM을 멈추고 머신 유형을 바꾼다(`gcloud compute instances stop` → `set-machine-type … --machine-type e2-small` → `start`). 다시 빌드할 때는 e2-medium으로 되돌린다.

### 리플레이

- `REPLAY_LOOP`를 비우면 끝에서 처음으로 돌아가 계속 반복한다. 600배속이면 한 바퀴 13.7분이고, 영도 파이오니어는 매 바퀴 2.5분쯤 장강 하구 ECA에 들어가 끝까지 머문다.
- 반복할 때 배가 출발 자리(부산항)로 순간 이동하고, 지도를 열어 둔 사람에게 「ECA를 벗어났어요」 토스트가 뜬다. 지금 동작 그대로다.
- 리플레이 시계는 서버 메모리에 있다. server 컨테이너가 다시 뜨면 처음부터 다시 돈다.

### 재시작 때 동작

- 모든 서비스가 `restart: unless-stopped`라서 프로세스가 죽으면 docker가 다시 띄운다. VM을 재부팅해도 docker가 부팅 때 켜지고 컨테이너도 따라 뜬다(`docker compose … down`으로 멈춘 것은 다시 뜨지 않는다).
- db(`db-data`)와 caddy 인증서(`caddy-data`)는 볼륨이라 재시작 뒤에도 남는다. 인증서를 다시 받지 않아도 된다.
- 고정 IP라 주소가 바뀌지 않는다. VM을 멈춰도 IP는 남는다(멈춘 동안 IP 비용은 조금 오른다).
- 재부팅 뒤 확인: `curl -s https://<사이트 주소>/api/health`.

### Cloud Run을 쓰지 않는 까닭

Cloud Run이 더 맞는 경우: 웹만 정적으로 오래 걸어 둘 때. 이 앱에는 다음이 걸린다.

- server의 리플레이 시계와 지도 WebSocket이 한 프로세스 메모리에 있다. 인스턴스가 여러 개 뜨거나 0으로 줄면 사람마다 다른 시각을 보거나 처음부터 다시 돈다. 최소·최대 인스턴스를 1로 묶어야 하고, 그러면 VM 한 대와 비용이 비슷하다.
- PostGIS를 Cloud SQL로 따로 둬야 하고(월 비용 추가), caddy의 `/api` 묶음을 서비스 두 개 + 부하 분산기나 웹 rewrites로 바꿔야 한다.
- HANDOFF 7절이 「GCP VM 1대 + docker compose」로 정해 두었고, 같은 compose를 로컬에서 확인했다.
