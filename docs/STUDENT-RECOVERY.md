# 學生更換瀏覽器後恢復登入

2026-12-11。原來同學號再次加入只顯示「請使用原本的瀏覽器」，現在由所屬教師發一次性恢復連結。

## 操作

1. 老師進入原課堂，在學生名單的姓名下按「恢復登入」。
2. 核對身分，私下將連結交給該學生；勿投影或傳到全班群組。
3. 學生在要繼續使用的瀏覽器開啟，按「恢復登入」。不需要新增學號。

連結15分鐘內限用一次，重新產生令前一條失效。產生連結不影響原瀏覽器，成功兌換才更新其身分憑證。原member ID、姓名、學號、所有已儲存作答、錄音及成績保留；舊裝置尚未上傳的錄音不會搬到新裝置。課堂結束後不可發碼或恢復。

## 權限與資料庫

增量SQL：supabase/migrations/20261211134229_student_recovery.sql。既有安裝只套用這一份增量；新安裝先沿既有schema/teachers等步驟建表，再套此增量。不要因新增第一個migration目錄而對舊部署執行全庫reset或盲目db push。

只在ts_members加兩個可空欄位；資料庫儲存恢復憑證的SHA256，不儲存原碼。兩個RPC均security invoker，PUBLIC、anon、authenticated均無EXECUTE，只有service_role可執行。發碼同時驗證member的實際課堂歸屬；admin只管理既有teacher_id=null課堂。恢復以單一條件UPDATE檢查課堂、有效期及一次性憑證，旋轉瀏覽器token並清除恢復憑證。API只允許已持有恢復後token的同一瀏覽器在丟失回應後重試。

網站用URL fragment攜帶連結憑證，按鈕確認後才兌換；成功即從目前網址移除憑證。不新增對外寄送或自動訊息功能。

## 驗證

- `npm run build`：TypeScript及正式建置通過。
- `node scripts/test-student-recovery.mjs`：用既有隔離PGlite環境測SQL；包括教師隔離、原管理員範圍、過期、重發、單次使用、結果保留及RPC授權。
- `node scripts/test-teacher-access.mjs`：110項權限檢查通過。
- `npm test -- tests/browser.spec.ts tests/student-recovery.spec.ts tests/teacher-access.spec.ts`：10項Chrome流程通過，包括既有錄音上傳、失敗恢復與課堂操作；恢復表單390px無水平溢出。
- `node scripts/verify-student-recovery.mjs <private-synthetic-fixture.json>`：正式Edge v35已通過19項檢查；包括跨教師阻擋、過期／錯碼／舊碼、不同瀏覽器並發只有一位成功、重試冪等性、舊登入撤銷、所有原答案相同。合成課堂／教師／學生以私人fixture精確記錄，驗收後刪除；沒有音檔上傳或AI呼叫。結果reviews/student-recovery-20261211/live-checks.json。

正式資料與權限基準存於私人 `~/.local/share/ten-second-recovery-20261211/`。開工前讀回9份正式Edge來源皆與本機一致；原本未提交的AI診斷／模型更新予以保留，本次git提交僅納入登入恢復差異，不替使用者一併提交歷史修改。

## 獨立複核限制

Gemini本機AGY帳戶額度用盡（429），沒有收到非空報告，不算獨立複核完成；未重送或改走付費服務。完整狀態與材料SHA見reviews/student-recovery-20261211/REVIEW.md。上述自動驗證不是獨立複核，也不是實體手機／Safari／全班壓測。
