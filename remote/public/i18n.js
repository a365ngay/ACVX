import { catalog } from './catalog.js';

export const languages = {
  vi: 'Tiếng Việt', en: 'English', zh: '简体中文', ja: '日本語', ko: '한국어',
  fr: 'Français', de: 'Deutsch', es: 'Español', pt: 'Português', th: 'ไทย',
};
const codes = Object.keys(languages);
export const messages = new Map(`
Tự học|Learning|学习|学習|학습|Apprentissage|Lernen|Aprendizaje|Aprendizado|การเรียนรู้
xong:|done:|完成：|完了:|완료:|terminé :|fertig:|completado:|concluído:|เสร็จแล้ว:
Đang chạy|Running|运行中|実行中|실행 중|En cours|Läuft|En ejecución|Em execução|กำลังทำงาน
Bị ngắt|Interrupted|已中断|中断|중단됨|Interrompu|Unterbrochen|Interrumpido|Interrompido|ถูกขัดจังหวะ
Sẵn sàng|Ready|就绪|準備完了|준비됨|Prêt|Bereit|Listo|Pronto|พร้อม
Chưa gửi được|Unable to send|无法发送|送信不可|전송 불가|Envoi impossible|Senden nicht möglich|No se puede enviar|Falha ao enviar|ส่งไม่ได้
Đang suy nghĩ|Thinking|思考中|思考中|생각 중|Réflexion|Denkt nach|Pensando|Pensando|กำลังคิด
Hỏi trước|Ask first|先询问|事前確認|먼저 묻기|Demander avant|Vorher fragen|Preguntar antes|Perguntar antes|ถามก่อน
Tự sửa file|Auto-edit files|自动编辑文件|ファイル自動編集|파일 자동 편집|Édition automatique|Automatisch bearbeiten|Autoeditar archivos|Editar automaticamente|แก้ไขไฟล์อัตโนมัติ
Lên kế hoạch|Plan|规划|計画|계획|Planifier|Planen|Planificar|Planejar|วางแผน
Toàn quyền|Full access|完全访问|フルアクセス|전체 권한|Accès complet|Vollzugriff|Acceso total|Acesso total|สิทธิ์เต็ม
Lịch hẹn|Schedule|定时任务|スケジュール|예약|Planification|Zeitplan|Programación|Agendamento|กำหนดเวลา
Nhóm agent|Agent team|智能体团队|エージェントチーム|에이전트 팀|Équipe d’agents|Agententeam|Equipo de agentes|Equipe de agentes|ทีมเอเจนต์
Nhóm dùng cho chat này|Team for this chat|当前对话的团队|このチャットのチーム|이 채팅의 팀|Équipe de ce chat|Team für diesen Chat|Equipo de este chat|Equipe deste chat|ทีมสำหรับแชตนี้
Theo cài đặt chung|Use global settings|使用全局设置|共通設定に従う|전체 설정 사용|Paramètres globaux|Globale Einstellungen|Ajustes globales|Configurações gerais|ใช้การตั้งค่าส่วนกลาง
Không dùng nhóm (1 agent)|No team (1 agent)|单个智能体|チームなし（1人）|팀 없음 (1개)|Sans équipe (1 agent)|Kein Team (1 Agent)|Sin equipo (1 agente)|Sem equipe (1 agente)|ไม่ใช้ทีม (1 เอเจนต์)
Mỗi tin một agent làm.|One agent per message.|每条消息由一个智能体处理。|各メッセージを1つのエージェントが担当します。|메시지당 에이전트 하나.|Un agent par message.|Ein Agent pro Nachricht.|Un agente por mensaje.|Um agente por mensagem.|หนึ่งเอเจนต์ต่อข้อความ
Mọi tin chạy cả nhóm.|The team handles every message.|所有消息由团队处理。|すべてチームで実行します。|모든 메시지를 팀으로 처리합니다.|L’équipe traite chaque message.|Das Team bearbeitet jede Nachricht.|El equipo procesa cada mensaje.|A equipe trata cada mensagem.|ทีมจัดการทุกข้อความ
Gõ /team hoặc /solo ở đầu tin để chọn riêng tin đó.|Start a message with /team or /solo to override.|在消息开头输入 /team 或 /solo 可单独指定。|先頭に /team または /solo を入力して指定できます。|메시지 앞에 /team 또는 /solo 를 입력하세요.|Commencez par /team ou /solo pour changer de mode.|Mit /team oder /solo pro Nachricht wählen.|Usa /team o /solo al inicio del mensaje.|Use /team ou /solo no início da mensagem.|ขึ้นต้นด้วย /team หรือ /solo เพื่อเลือกโหมด
Xem nhóm làm việc thế nào, sửa trong Cài đặt|View and edit teams in Settings|在设置中查看和编辑团队|設定でチームを確認・編集|설정에서 팀 보기 및 편집|Gérer les équipes dans les paramètres|Teams in den Einstellungen verwalten|Gestionar equipos en Ajustes|Gerenciar equipes nas configurações|จัดการทีมในการตั้งค่า
gửi tin nhắn tự động theo giờ|send messages automatically|定时发送消息|メッセージの自動送信|메시지 자동 전송|envoi automatique|automatisch senden|envío automático|envio automático|ส่งข้อความอัตโนมัติ
Phiên đồng bộ|Synced sessions|已同步会话|同期セッション|동기화된 세션|Sessions synchronisées|Synchronisierte Sitzungen|Sesiones sincronizadas|Sessões sincronizadas|เซสชันที่ซิงค์
đang hiện|active|使用中|適用中|사용 중|actif|aktiv|activo|ativo|ใช้งานอยู่
Theo chủ đề|Match theme|跟随主题|テーマに合わせる|테마에 맞춤|Selon le thème|Wie Design|Según el tema|Conforme o tema|ตามธีม
Than chì|Graphite|石墨|グラファイト|흑연|Graphite|Graphit|Grafito|Grafite|กราไฟต์
Đêm xanh|Midnight|午夜蓝|ミッドナイト|미드나이트|Bleu nuit|Mitternacht|Medianoche|Meia-noite|เที่ยงคืน
Mực tím|Violet ink|紫墨|紫インク|보라 잉크|Encre violette|Violette Tinte|Tinta violeta|Tinta violeta|หมึกม่วง
Hổ phách|Amber|琥珀|琥珀|호박색|Ambre|Bernstein|Ámbar|Âmbar|อำพัน
Giấy|Paper|纸张|ペーパー|종이|Papier|Papier|Papel|Papel|กระดาษ
Sương|Mist|薄雾|霧|안개|Brume|Nebel|Niebla|Névoa|หมอก
Cổ điển|Classic|经典|クラシック|클래식|Classique|Klassisch|Clásico|Clássico|คลาสสิก
Ngôn ngữ|Language|语言|言語|언어|Langue|Sprache|Idioma|Idioma|ภาษา
Theo hệ thống|System default|跟随系统|システム設定|시스템 기본값|Système|Systemstandard|Sistema|Sistema|ตามระบบ
Chat mới|New chat|新建对话|新しいチャット|새 채팅|Nouveau chat|Neuer Chat|Nuevo chat|Novo chat|แชตใหม่
Tìm mọi phiên|Search sessions|搜索会话|セッション検索|세션 검색|Rechercher|Sitzungen suchen|Buscar sesiones|Buscar sessões|ค้นหาเซสชัน
Dự án|Projects|项目|プロジェクト|프로젝트|Projets|Projekte|Proyectos|Projetos|โปรเจกต์
Chat|Chats|对话|チャット|채팅|Chats|Chats|Chats|Chats|แชต
Lịch sử|History|历史|履歴|기록|Historique|Verlauf|Historial|Histórico|ประวัติ
Lọc thư mục dự án|Filter project folders|筛选项目文件夹|プロジェクトを絞り込む|프로젝트 폴더 필터|Filtrer les dossiers|Projektordner filtern|Filtrar carpetas|Filtrar pastas|กรองโฟลเดอร์โปรเจกต์
Thư mục tạm|Temp folders|临时文件夹|一時フォルダー|임시 폴더|Dossiers temporaires|Temporäre Ordner|Temporales|Temporárias|โฟลเดอร์ชั่วคราว
Mục ẩn|Hidden|已隐藏|非表示|숨김|Masqués|Ausgeblendet|Ocultos|Ocultos|ซ่อนอยู่
Thùng rác|Trash|回收站|ゴミ箱|휴지통|Corbeille|Papierkorb|Papelera|Lixeira|ถังขยะ
Tất cả|All|全部|すべて|전체|Tous|Alle|Todos|Todos|ทั้งหมด
Báo cáo|Reports|报告|レポート|보고서|Rapports|Berichte|Informes|Relatórios|รายงาน
Cài đặt|Settings|设置|設定|설정|Paramètres|Einstellungen|Ajustes|Configurações|การตั้งค่า
Phím tắt|Shortcuts|快捷键|ショートカット|단축키|Raccourcis|Tastenkürzel|Atajos|Atalhos|แป้นลัด
Cài ứng dụng|Install app|安装应用|アプリをインストール|앱 설치|Installer|App installieren|Instalar aplicación|Instalar aplicativo|ติดตั้งแอป
Chat này|This chat|当前对话|このチャット|현재 채팅|Ce chat|Dieser Chat|Este chat|Este chat|แชตนี้
Tên chat|Chat name|对话名称|チャット名|채팅 이름|Nom du chat|Chatname|Nombre del chat|Nome do chat|ชื่อแชต
Chat chưa đặt tên|Untitled chat|未命名对话|無題のチャット|제목 없는 채팅|Chat sans titre|Unbenannter Chat|Chat sin título|Chat sem título|แชตไม่มีชื่อ
Gửi|Send|发送|送信|보내기|Envoyer|Senden|Enviar|Enviar|ส่ง
Dừng|Stop|停止|停止|중지|Arrêter|Stoppen|Detener|Parar|หยุด
Tin nhắn|Message|消息|メッセージ|메시지|Message|Nachricht|Mensaje|Mensagem|ข้อความ
Đính kèm tệp|Attach file|添加附件|ファイルを添付|파일 첨부|Joindre un fichier|Datei anhängen|Adjuntar archivo|Anexar arquivo|แนบไฟล์
Đóng|Close|关闭|閉じる|닫기|Fermer|Schließen|Cerrar|Fechar|ปิด
Hủy|Cancel|取消|キャンセル|취소|Annuler|Abbrechen|Cancelar|Cancelar|ยกเลิก
Lưu|Save|保存|保存|저장|Enregistrer|Speichern|Guardar|Salvar|บันทึก
Xoá|Delete|删除|削除|삭제|Supprimer|Löschen|Eliminar|Excluir|ลบ
Thêm dự án|Add project|添加项目|プロジェクトを追加|프로젝트 추가|Ajouter un projet|Projekt hinzufügen|Añadir proyecto|Adicionar projeto|เพิ่มโปรเจกต์
Tạo nhóm|Create group|创建分组|グループ作成|그룹 만들기|Créer un groupe|Gruppe erstellen|Crear grupo|Criar grupo|สร้างกลุ่ม
Mới nhất|Latest|最新|最新|최신|Récents|Neueste|Recientes|Recentes|ล่าสุด
Cập nhật lịch sử|Refresh history|刷新历史|履歴を更新|기록 새로고침|Actualiser l’historique|Verlauf aktualisieren|Actualizar historial|Atualizar histórico|รีเฟรชประวัติ
Chưa mở chat nào|No chat open|尚未打开对话|チャットが開かれていません|열린 채팅 없음|Aucun chat ouvert|Kein Chat geöffnet|Ningún chat abierto|Nenhum chat aberto|ยังไม่ได้เปิดแชต
Tìm trong lịch sử|Search history|搜索历史|履歴を検索|기록 검색|Rechercher dans l’historique|Verlauf durchsuchen|Buscar en el historial|Pesquisar histórico|ค้นหาประวัติ
Mở một chat để chỉnh.|Open a chat to edit its settings.|打开对话以编辑设置。|チャットを開いて設定を変更します。|채팅을 열어 설정을 변경하세요.|Ouvrez un chat pour le configurer.|Öffnen Sie zum Bearbeiten einen Chat.|Abre un chat para configurarlo.|Abra um chat para configurá-lo.|เปิดแชตเพื่อแก้ไขการตั้งค่า
Chọn một thư mục trong tab Dự án để mở chat hoặc phiên cũ của mọi tài khoản, hoặc tạo chat mới.|Select a project folder to reopen a chat or session from any account, or start a new chat.|选择项目文件夹以打开任意账户的历史会话，或新建对话。|プロジェクトから過去のセッションを開くか、新しいチャットを開始します。|프로젝트에서 이전 세션을 열거나 새 채팅을 시작하세요.|Choisissez un dossier pour reprendre une session ou créez un chat.|Öffnen Sie im Projekt eine frühere Sitzung oder starten Sie einen neuen Chat.|Elige una carpeta para abrir una sesión anterior o inicia un chat.|Escolha uma pasta para retomar uma sessão ou inicie um chat.|เลือกโฟลเดอร์โปรเจกต์เพื่อเปิดเซสชันเดิมหรือเริ่มแชตใหม่
Nhắn cho agent… (@ chèn tệp, / chọn skill, dán ảnh hoặc kéo thả tệp để đính kèm)|Message the agent… (@ files, / skills, paste images or drop files)|给智能体发消息…（@ 文件，/ 技能，粘贴图片或拖入文件）|エージェントに送信…（@ ファイル、/ スキル、画像貼り付け・ファイルドロップ）|에이전트에게 메시지… (@ 파일, / 스킬, 이미지 붙여넣기 또는 파일 드롭)|Message à l’agent… (@ fichiers, / compétences, collez une image ou déposez un fichier)|Nachricht an Agent… (@ Dateien, / Skills, Bilder einfügen oder Dateien ablegen)|Mensaje al agente… (@ archivos, / habilidades, pega imágenes o arrastra archivos)|Mensagem ao agente… (@ arquivos, / habilidades, cole imagens ou solte arquivos)|ส่งข้อความถึงเอเจนต์… (@ ไฟล์, / ทักษะ, วางภาพหรือลากไฟล์)
Enter gửi · Shift+Enter xuống dòng · Ctrl+/ phím tắt|Enter send · Shift+Enter new line · Ctrl+/ shortcuts|Enter 发送 · Shift+Enter 换行 · Ctrl+/ 快捷键|Enter 送信 · Shift+Enter 改行 · Ctrl+/ キー一覧|Enter 전송 · Shift+Enter 줄 바꿈 · Ctrl+/ 단축키|Entrée envoyer · Maj+Entrée nouvelle ligne · Ctrl+/ raccourcis|Enter senden · Shift+Enter Umbruch · Ctrl+/ Kürzel|Enter enviar · Shift+Enter nueva línea · Ctrl+/ atajos|Enter enviar · Shift+Enter nova linha · Ctrl+/ atalhos|Enter ส่ง · Shift+Enter ขึ้นบรรทัดใหม่ · Ctrl+/ แป้นลัด
Tài khoản & model|Accounts & models|账户与模型|アカウントとモデル|계정 및 모델|Comptes et modèles|Konten und Modelle|Cuentas y modelos|Contas e modelos|บัญชีและโมเดล
Điều phối|Routing|调度|ルーティング|라우팅|Routage|Routing|Enrutamiento|Roteamento|การจัดสรร
Skill & MCP|Skills & MCP|技能与 MCP|スキルと MCP|스킬 및 MCP|Compétences et MCP|Skills und MCP|Habilidades y MCP|Habilidades e MCP|ทักษะและ MCP
Trình duyệt|Browser|浏览器|ブラウザー|브라우저|Navigateur|Browser|Navegador|Navegador|เบราว์เซอร์
Điện thoại|Mobile|手机|モバイル|모바일|Mobile|Mobilgerät|Móvil|Celular|มือถือ
Dữ liệu & chuyển máy|Data & migration|数据与迁移|データと移行|데이터 및 이전|Données et migration|Daten und Umzug|Datos y migración|Dados e migração|ข้อมูลและการย้ายเครื่อง
Giao diện|Appearance|外观|外観|모양|Apparence|Darstellung|Apariencia|Aparência|รูปลักษณ์
Chế độ|Mode|模式|モード|모드|Mode|Modus|Modo|Modo|โหมด
Sáng|Light|浅色|ライト|라이트|Clair|Hell|Claro|Claro|สว่าง
Tối|Dark|深色|ダーク|다크|Sombre|Dunkel|Oscuro|Escuro|มืด
Chủ đề|Theme|主题|テーマ|테마|Thème|Design|Tema|Tema|ธีม
Màu nhấn|Accent color|强调色|アクセント色|강조 색상|Couleur d’accent|Akzentfarbe|Color de énfasis|Cor de destaque|สีเน้น
Cỡ chữ & mật độ|Text size & density|字号与密度|文字サイズと密度|글자 크기 및 밀도|Taille et densité|Schriftgröße und Dichte|Tamaño y densidad|Tamanho e densidade|ขนาดข้อความและความหนาแน่น
Cỡ chữ|Text size|字号|文字サイズ|글자 크기|Taille du texte|Schriftgröße|Tamaño de texto|Tamanho do texto|ขนาดข้อความ
Mật độ|Density|密度|密度|밀도|Densité|Dichte|Densidad|Densidade|ความหนาแน่น
Gọn|Compact|紧凑|コンパクト|좁게|Compact|Kompakt|Compacto|Compacto|กะทัดรัด
Vừa|Normal|标准|標準|보통|Normal|Normal|Normal|Normal|ปกติ
Thoáng|Spacious|宽松|ゆったり|넓게|Aéré|Weit|Amplio|Espaçoso|กว้าง
Chuyển động|Motion|动画|モーション|동작|Animations|Bewegung|Animaciones|Animações|การเคลื่อนไหว
Đầy đủ|Full|全部|フル|전체|Complètes|Vollständig|Completas|Completas|เต็มรูปแบบ
Giảm|Reduced|减少|軽減|줄이기|Réduites|Reduziert|Reducidas|Reduzidas|ลด
Về mặc định|Reset defaults|恢复默认设置|初期設定に戻す|기본값 복원|Réinitialiser|Zurücksetzen|Restablecer|Restaurar padrão|คืนค่าเริ่มต้น
Đang tải…|Loading…|加载中…|読み込み中…|불러오는 중…|Chargement…|Wird geladen…|Cargando…|Carregando…|กำลังโหลด…
Thư mục làm việc cho chat mới:|Working folder for the new chat:|新对话的工作目录：|新規チャットの作業フォルダー：|새 채팅의 작업 폴더:|Dossier de travail du nouveau chat :|Arbeitsordner des neuen Chats:|Carpeta del nuevo chat:|Pasta do novo chat:|โฟลเดอร์ทำงานสำหรับแชตใหม่:
Đang mở cuộc trò chuyện, vui lòng đợi.|Opening chat, please wait.|正在打开对话，请稍候。|チャットを開いています。|채팅을 여는 중입니다.|Ouverture du chat en cours.|Chat wird geöffnet.|Abriendo el chat.|Abrindo o chat.|กำลังเปิดแชต โปรดรอ
Chưa có cuộc chat nào.|No chats yet.|暂无对话。|チャットはまだありません。|채팅이 없습니다.|Aucun chat.|Noch keine Chats.|No hay chats.|Nenhum chat ainda.|ยังไม่มีแชต
Mở phiên cũ trong Lịch sử|Open a session from history|从历史记录打开会话|履歴から開く|기록에서 세션 열기|Ouvrir une session passée|Sitzung aus Verlauf öffnen|Abrir sesión del historial|Abrir sessão do histórico|เปิดเซสชันจากประวัติ
Nạp lịch sử|Load history|加载历史|履歴を読み込む|기록 불러오기|Charger l’historique|Verlauf laden|Cargar historial|Carregar histórico|โหลดประวัติ
Xuống tin mới nhất|Jump to latest message|跳至最新消息|最新のメッセージへ|최신 메시지로 이동|Dernier message|Zur neuesten Nachricht|Ir al último mensaje|Ir à última mensagem|ไปยังข้อความล่าสุด
Tệp của dự án|Project files|项目文件|プロジェクトファイル|프로젝트 파일|Fichiers du projet|Projektdateien|Archivos del proyecto|Arquivos do projeto|ไฟล์โปรเจกต์
Thư mục dự án|Project folder|项目文件夹|プロジェクトフォルダー|프로젝트 폴더|Dossier du projet|Projektordner|Carpeta del proyecto|Pasta do projeto|โฟลเดอร์โปรเจกต์
Tên hiển thị (không bắt buộc)|Display name (optional)|显示名称（可选）|表示名（任意）|표시 이름(선택)|Nom affiché (facultatif)|Anzeigename (optional)|Nombre visible (opcional)|Nome de exibição (opcional)|ชื่อที่แสดง (ไม่บังคับ)
Thuộc nhóm|Group|所属分组|グループ|그룹|Groupe|Gruppe|Grupo|Grupo|กลุ่ม
Mở chat mới ở thư mục này|Start a chat in this folder|在此文件夹中新建对话|このフォルダーで開始|이 폴더에서 채팅 시작|Créer un chat ici|Chat in diesem Ordner starten|Iniciar chat en esta carpeta|Iniciar chat nesta pasta|เริ่มแชตในโฟลเดอร์นี้
Đổi…|Change…|更改…|変更…|변경…|Modifier…|Ändern…|Cambiar…|Alterar…|เปลี่ยน…
Dự án: theo thứ tự chung.|Project: default order.|项目：默认顺序。|プロジェクト：既定の順序。|프로젝트: 기본 순서.|Projet : ordre par défaut.|Projekt: Standardreihenfolge.|Proyecto: orden predeterminado.|Projeto: ordem padrão.|โปรเจกต์: ลำดับเริ่มต้น
Agent, model và effort của chat này chọn ở nút cạnh ô nhắn.|Choose agent, model and effort next to the message box.|在输入框旁选择智能体、模型和推理强度。|入力欄の横でエージェント、モデル、推論量を選択します。|입력창 옆에서 에이전트, 모델과 추론 수준을 선택하세요.|Choisissez l’agent, le modèle et l’effort près du champ de saisie.|Agent, Modell und Aufwand neben dem Eingabefeld wählen.|Elige agente, modelo y esfuerzo junto al cuadro de texto.|Escolha agente, modelo e esforço ao lado do campo de mensagem.|เลือกเอเจนต์ โมเดล และระดับการคิดข้างกล่องข้อความ
Chọn…|Browse…|浏览…|参照…|찾아보기…|Parcourir…|Durchsuchen…|Explorar…|Procurar…|เรียกดู…
Thêm|Add|添加|追加|추가|Ajouter|Hinzufügen|Añadir|Adicionar|เพิ่ม
Chọn một chủ đề tối và một chủ đề sáng; chế độ ở trên quyết định cái nào đang hiện.|Choose one dark and one light theme. The mode determines which is active.|各选一个深浅主题，按模式显示。|ライトとダークのテーマを選びます。モードに応じて切り替わります。|모드에 따라 사용할 밝은 테마와 어두운 테마를 선택하세요.|Choisissez un thème clair et un sombre selon le mode.|Je ein helles und dunkles Design auswählen. Der Modus bestimmt die Anzeige.|Elige un tema claro y uno oscuro según el modo.|Escolha um tema claro e um escuro conforme o modo.|เลือกธีมสว่างและมืดตามโหมดที่ใช้งาน
Tự đổi giữa chủ đề tối và sáng bên dưới theo cài đặt hệ thống.|Switch themes automatically with the system.|自动跟随系统切换主题。|システムに合わせて自動で切り替えます。|시스템에 맞춰 자동 전환합니다.|Suivre le thème du système.|Dem Systemdesign folgen.|Cambiar según el sistema.|Alternar conforme o sistema.|เปลี่ยนธีมตามระบบอัตโนมัติ
Chọn "Theo hệ thống" để tự đổi theo hệ điều hành.|Select System default to switch automatically.|选择跟随系统以自动切换。|自動切替にはシステム設定を選択します。|자동 전환하려면 시스템 기본값을 선택하세요.|Choisissez Système pour le mode automatique.|Für automatischen Wechsel Systemstandard wählen.|Elige Sistema para el cambio automático.|Escolha Sistema para alternar automaticamente.|เลือกตามระบบเพื่อสลับอัตโนมัติ
Giảm: tắt hiệu ứng trượt / mờ dần, hợp với máy yếu hoặc điều khiển từ xa.|Reduced motion disables slides and fades for slower devices and remote access.|减少动画可关闭滑动与淡入淡出，适合低性能设备或远程访问。|軽減するとスライドとフェードを無効にします。|줄이기는 슬라이드와 페이드 효과를 끕니다.|Le mode réduit désactive les transitions.|Reduziert deaktiviert Gleit- und Blendeffekte.|El modo reducido desactiva las transiciones.|O modo reduzido desativa as transições.|ลดการเคลื่อนไหวเพื่อปิดเอฟเฟกต์เลื่อนและจาง
Cập nhật ứng dụng|App updates|应用更新|アプリの更新|앱 업데이트|Mises à jour|App-Updates|Actualizaciones|Atualizações|อัปเดตแอป
Phiên bản đang dùng|Current version|当前版本|現在のバージョン|현재 버전|Version actuelle|Aktuelle Version|Versión actual|Versão atual|เวอร์ชันปัจจุบัน
Đã có bản mới|New version available|有新版本|新しいバージョンがあります|새 버전 있음|Nouvelle version disponible|Neue Version verfügbar|Nueva versión disponible|Nova versão disponível|มีเวอร์ชันใหม่
Cập nhật ngay|Update now|立即更新|今すぐ更新|지금 업데이트|Mettre à jour|Jetzt aktualisieren|Actualizar ahora|Atualizar agora|อัปเดตเลย
Kiểm tra cập nhật|Check for updates|检查更新|更新を確認|업데이트 확인|Rechercher des mises à jour|Nach Updates suchen|Buscar actualizaciones|Verificar atualizações|ตรวจหาอัปเดต
Đang tải bản cập nhật, xem tiến trình ở góc dưới bên phải.|Downloading the update. Progress shows in the bottom-right corner.|正在下载更新，进度显示在右下角。|更新をダウンロード中です。進行状況は右下に表示されます。|업데이트를 다운로드 중입니다. 진행 상황은 오른쪽 아래에 표시됩니다.|Téléchargement de la mise à jour. La progression s’affiche en bas à droite.|Update wird geladen. Der Fortschritt erscheint unten rechts.|Descargando la actualización. El progreso aparece abajo a la derecha.|Baixando a atualização. O progresso aparece no canto inferior direito.|กำลังดาวน์โหลดอัปเดต ดูความคืบหน้าที่มุมขวาล่าง
ACVX tự kiểm tra bản mới khi mở và mỗi 6 giờ. Bản cập nhật được kiểm tra chữ ký trước khi cài. Hãy lưu công việc trước khi cập nhật vì ACVX sẽ khởi động lại.|ACVX checks for a new version at launch and every 6 hours. Updates are signature-verified before install. Save your work first, because ACVX restarts.|ACVX 会在启动时及每 6 小时检查新版本。更新在安装前会验证签名。ACVX 会重新启动，请先保存工作。|ACVX は起動時と 6 時間ごとに新しいバージョンを確認します。更新はインストール前に署名を検証します。ACVX は再起動するので、作業を保存してください。|ACVX는 시작할 때와 6시간마다 새 버전을 확인합니다. 업데이트는 설치 전에 서명을 검증합니다. ACVX가 다시 시작되므로 작업을 먼저 저장하세요.|ACVX recherche une nouvelle version au démarrage et toutes les 6 heures. La signature est vérifiée avant l’installation. Enregistrez votre travail : ACVX redémarre.|ACVX sucht beim Start und alle 6 Stunden nach einer neuen Version. Updates werden vor der Installation per Signatur geprüft. Sichern Sie Ihre Arbeit, da ACVX neu startet.|ACVX busca una versión nueva al iniciar y cada 6 horas. La firma se verifica antes de instalar. Guarda tu trabajo, porque ACVX se reinicia.|O ACVX procura uma nova versão ao abrir e a cada 6 horas. A assinatura é verificada antes da instalação. Salve seu trabalho, pois o ACVX reinicia.|ACVX ตรวจหาเวอร์ชันใหม่เมื่อเปิดและทุก 6 ชั่วโมง ตรวจลายเซ็นก่อนติดตั้ง บันทึกงานก่อน เพราะ ACVX จะเริ่มใหม่
Bạn đang mở ACVX trong trình duyệt. Chỉ ứng dụng desktop tự cập nhật được; tải bản mới tại trang phát hành.|You are using ACVX in a browser. Only the desktop app updates itself; download new versions from the releases page.|你正在浏览器中使用 ACVX。只有桌面应用能自动更新；请在发布页下载新版本。|ブラウザで ACVX を使用しています。自動更新はデスクトップアプリのみです。新しいバージョンはリリースページから入手してください。|브라우저에서 ACVX를 사용 중입니다. 데스크톱 앱만 스스로 업데이트됩니다. 새 버전은 릴리스 페이지에서 받으세요.|Vous utilisez ACVX dans un navigateur. Seule l’app de bureau se met à jour seule ; téléchargez les nouvelles versions sur la page des versions.|Sie nutzen ACVX im Browser. Nur die Desktop-App aktualisiert sich selbst; neue Versionen gibt es auf der Release-Seite.|Usas ACVX en un navegador. Solo la app de escritorio se actualiza sola; descarga las versiones nuevas en la página de lanzamientos.|Você está usando o ACVX no navegador. Só o app desktop se atualiza sozinho; baixe novas versões na página de lançamentos.|คุณกำลังใช้ ACVX ในเบราว์เซอร์ มีเพียงแอปเดสก์ท็อปที่อัปเดตเองได้ ดาวน์โหลดเวอร์ชันใหม่จากหน้ารุ่นที่เผยแพร่
Mở trang phát hành|Open releases page|打开发布页|リリースページを開く|릴리스 페이지 열기|Ouvrir la page des versions|Release-Seite öffnen|Abrir lanzamientos|Abrir lançamentos|เปิดหน้ารุ่นที่เผยแพร่
`.trim().split('\n').map(line => line.split('|')).map(row => [row[0], row]));

for (const row of catalog) messages.set(row[0], row);

export function resolveLanguage(preference, preferred = []) {
  if (codes.includes(preference)) return preference;
  return preferred.map(tag => tag.toLowerCase().split(/[-_]/)[0]).find(code => codes.includes(code)) ?? 'en';
}

const key = 'acvx.language';
let preference = 'auto';
try { preference = localStorage.getItem(key) || 'auto'; } catch { /* private mode */ }
// The same Markdown renderer also runs in Node without a browser profile.
let current = typeof document === 'undefined' ? 'vi' : resolveLanguage(preference, navigator.languages);
export const locale = () => current;
const aliases = new Map([
  ['Huỷ', 'Hủy'], ['Tìm trong mọi phiên', 'Tìm mọi phiên'], ['Tìm trong mọi phiên (không cần dấu)', 'Tìm mọi phiên'],
  ['Hiện mục đã ẩn', 'Mục ẩn'], ['Hiện thư mục tạm', 'Thư mục tạm'], ['Bảng phím tắt', 'Phím tắt'],
  ['Thêm dự án (thư mục)', 'Thêm dự án'], ['Cập nhật lịch sử mọi tài khoản', 'Cập nhật lịch sử'],
  ['Báo cáo lượt chạy và chi phí', 'Báo cáo'], ['Dừng lượt này', 'Dừng'], ['Dừng lượt đang chạy', 'Dừng'],
  ['Chế độ sáng tối', 'Chế độ'], ['Trình duyệt trong ACVX', 'Trình duyệt'],
]);

export function tr(text, lang = current) {
  if (lang === 'vi' || typeof text !== 'string') return text;
  const source = text.trim();
  const suffix = messages.has(source) ? '' : source.match(/ \((?:Ctrl[^)]*|Esc|Enter)\)$/)?.[0] ?? '';
  const name = suffix ? source.slice(0, -suffix.length) : source;
  const label = messages.get(aliases.get(name) ?? name)?.[codes.indexOf(lang)];
  return label ? text.replace(source, () => label + suffix) : text;
}

// Only look up the fixed parts of template literals. Values never become translation keys.
export function tf(parts, ...values) {
  const source = parts.join(' {} ').trim();
  const row = messages.get(source);
  if (current === 'vi' || !row) {
    return parts.reduce((out, part, i) => i ? out + String(values[i - 1]) + part : part, '');
  }
  let i = 0;
  const label = row[codes.indexOf(current)].replaceAll('{}', () => String(values[i++]));
  return parts[0].match(/^\s*/)[0] + label + parts.at(-1).match(/\s*$/)[0];
}

// Capture only the original template, before any account, project or message data is inserted.
export function localizeTemplate(doc) {
  const bindings = [];
  const bind = (value, write) => {
    const source = value.trim();
    if (messages.has(source) || tr(source, 'en') !== source) {
      bindings.push(() => write(value.replace(source, () => tr(source))));
    }
  };
  for (const el of doc.body.querySelectorAll('*:not(script):not(style)')) {
    for (const node of el.childNodes) {
      if (node.nodeType === 3) bind(node.data, value => { node.data = value; });
    }
    for (const attr of ['placeholder', 'title', 'aria-label', 'alt']) {
      if (el.hasAttribute(attr)) bind(el.getAttribute(attr), value => el.setAttribute(attr, value));
    }
  }
  const apply = () => {
    doc.documentElement.lang = current;
    for (const update of bindings) update();
  };
  apply();
  return apply;
}

export function languagePicker(h, change) {
  const select = h('select', { 'aria-label': tr('Ngôn ngữ'), onchange: e => {
    preference = e.target.value;
    try { localStorage.setItem(key, preference); } catch { /* apply for this session */ }
    current = resolveLanguage(preference, navigator.languages);
    change();
  } }, Object.entries({ auto: tr('Theo hệ thống'), ...languages }).map(([code, name]) =>
    h('option', { value: code }, name)));
  select.value = Object.hasOwn(languages, preference) ? preference : 'auto';
  return select;
}
