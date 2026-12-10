"""User authored course import and its isolated, click-driven review state."""
import json, uuid, re, unicodedata
from datetime import datetime, timedelta, timezone
from sqlalchemy import text

ZONE=timezone(timedelta(hours=8))
MEMORY_GAPS=(2,5,10,30,90,120)
TRANSFER_GAPS=(10,30,60,90,120)
# 复习节奏的默认值，与可配置前的写死行为一致。
# rotation-window=12 表示同时最多 12 条参与轮播；0 表示不限制。
REVIEW_DEFAULTS={'fuzzy-review-days':1,'relearn-review-days':1,'fuzzy-repeat-min':2,'fuzzy-repeat-max':4,'rotation-window':12,
 'same-day-exit-remember':2,'same-day-exit-fuzzy':10,'same-day-exit-familiar':1}
# same-day-exit-remember 默认仍是2：新学项和重新学习后的首轮复习需要两次确认离场。
# 已处于「认识」状态的复习项由 _next_state 单独放行，当天首次「认识」即推进，不受此默认值限制。
# 2026-12-10 起「模糊」统一按 review-gaps-remember 首档改期，当天不再重排；
# fuzzy-review-days、relearn-review-days、same-day-exit-fuzzy 仅为兼容旧设置保留，不影响新评分。

def parse_gaps(value,fallback):
 """逗号分隔的正整数序列；非法（非数字、非正、非升序）时整条回退到默认值。"""
 try: gaps=tuple(int(part.strip()) for part in str(value).split(','))
 except (TypeError,ValueError): return fallback
 if not 1<=len(gaps)<=12: return fallback
 if any(gap<1 or gap>3650 for gap in gaps): return fallback
 if any(later<=earlier for earlier,later in zip(gaps,gaps[1:])): return fallback
 return gaps

def _whole(settings,key,low=1,high=60):
 value=settings.get(key,REVIEW_DEFAULTS[key])
 if type(value) is not int or not low<=value<=high: return REVIEW_DEFAULTS[key]
 return value

def review_plan(settings=None):
 """把 app_settings 里的复习节奏解析成间隔方案；每次调用现读，保证保存后立即生效。"""
 settings=settings or {}
 plan=dict(memory=parse_gaps(settings.get('review-gaps-remember'),MEMORY_GAPS),
           transfer=parse_gaps(settings.get('review-gaps-transfer'),TRANSFER_GAPS),
           fuzzy_days=_whole(settings,'fuzzy-review-days'),
           relearn_days=_whole(settings,'relearn-review-days'),
           window=_whole(settings,'rotation-window',0,100),
           # 当天累计评到第几次才离场：三项独立，1–3 次。
           exit_remember=_whole(settings,'same-day-exit-remember',1,3),
           exit_fuzzy=_whole(settings,'same-day-exit-fuzzy',1,10),
           exit_familiar=_whole(settings,'same-day-exit-familiar',1,3))
 low=_whole(settings,'fuzzy-repeat-min',0);high=_whole(settings,'fuzzy-repeat-max',0)
 plan['repeat_min'],plan['repeat_max']=(low,high) if low<=high else (high,low)
 return plan

def _repeat_gap(item_id,plan):
 span=plan['repeat_max']-plan['repeat_min']
 return plan['repeat_min']+(sum(item_id.encode('utf-8'))% (span+1)) if span>0 else plan['repeat_min']

def install(c):
 c.execute(text('CREATE TABLE IF NOT EXISTS user_courses(id TEXT PRIMARY KEY,title TEXT NOT NULL,created_at TEXT NOT NULL,source_json TEXT NOT NULL)'))
 c.execute(text('CREATE TABLE IF NOT EXISTS user_course_groups(id TEXT PRIMARY KEY,course_id TEXT NOT NULL,position INTEGER NOT NULL,payload TEXT NOT NULL,UNIQUE(course_id,position))'))
 c.execute(text('CREATE TABLE IF NOT EXISTS user_course_items(id TEXT PRIMARY KEY,course_id TEXT NOT NULL,group_id TEXT NOT NULL,group_position INTEGER NOT NULL,item_position INTEGER NOT NULL,item_type TEXT NOT NULL,prompt TEXT NOT NULL,answer TEXT NOT NULL,accepted_answers TEXT NOT NULL,payload TEXT NOT NULL,UNIQUE(group_id,item_position))'))
 c.execute(text('CREATE TABLE IF NOT EXISTS user_learning_state(item_id TEXT PRIMARY KEY,status TEXT NOT NULL DEFAULT \'new\',due_day TEXT,seen_day TEXT,seen_count INTEGER NOT NULL DEFAULT 0,remember_today INTEGER NOT NULL DEFAULT 0,fuzzy_today INTEGER NOT NULL DEFAULT 0,last_confidence TEXT,updated_at TEXT)'))
 c.execute(text('CREATE TABLE IF NOT EXISTS user_learning_events(id TEXT PRIMARY KEY,item_id TEXT NOT NULL,day TEXT NOT NULL,confidence TEXT NOT NULL,created_at TEXT NOT NULL)'))
 c.execute(text('CREATE TABLE IF NOT EXISTS user_learning_meta(key TEXT PRIMARY KEY,value INTEGER NOT NULL)'))
 c.execute(text("INSERT OR IGNORE INTO user_learning_meta VALUES('event_no',0)"))
 columns={r[1] for r in c.execute(text('PRAGMA table_info(user_learning_state)'))}
 if 'repeat_after_no' not in columns:c.execute(text('ALTER TABLE user_learning_state ADD COLUMN repeat_after_no INTEGER NOT NULL DEFAULT 0'))
 if 'interval_index' not in columns:c.execute(text('ALTER TABLE user_learning_state ADD COLUMN interval_index INTEGER NOT NULL DEFAULT 0'))
 event_columns={r[1] for r in c.execute(text('PRAGMA table_info(user_learning_events)'))}
 if 'pre_state' not in event_columns:c.execute(text('ALTER TABLE user_learning_events ADD COLUMN pre_state TEXT'))
 c.execute(text('CREATE INDEX IF NOT EXISTS user_items_order ON user_course_items(course_id,group_position,item_position)') )
 c.execute(text('CREATE INDEX IF NOT EXISTS user_state_due ON user_learning_state(due_day,status)'))

def normalize_answer(value):
 """Compare answers without case, punctuation, curly apostrophes or full-width forms.

 The spelling slots strip terminal punctuation while typing, so the stored
 sentence answer ("...station.") and the submitted draft ("...station") must
 normalize to the same text.
 """
 text=unicodedata.normalize('NFKC',str(value or ''))
 text=text.replace('’',"'").replace('‘',"'").replace('“','"').replace('”','"')
 text=re.sub(r'\s+',' ',text).strip()
 return text.rstrip('.!?。！？').strip().casefold()

def _str(v): return isinstance(v,str) and bool(v.strip())
def _used(items,vocab):
 if not isinstance(items,list) or not all(_str(x) for x in items):return False
 known={x['en'].strip().casefold() for x in vocab if isinstance(x,dict) and _str(x.get('en'))} if isinstance(vocab,list) else set()
 return all(x.strip().casefold() in known for x in items)

def normalize_course(data):
 """Adapt the authored foundation-course format while retaining its source fields."""
 if not isinstance(data,dict) or not isinstance(data.get('groups'),list):return data
 groups=data['groups']
 if not data.get('course_title') and not any(isinstance(g,dict) and isinstance(g.get('vocabulary'),list) and g['vocabulary'] and isinstance(g['vocabulary'][0],dict) and 'english' in g['vocabulary'][0] for g in groups):return data
 normalized=[]
 for g in groups:
  if not isinstance(g,dict): normalized.append(g); continue
  raw_words=g.get('vocabulary') if isinstance(g.get('vocabulary'),list) else []
  names=[w.get('english','').strip() for w in raw_words if isinstance(w,dict) and _str(w.get('english'))]
  known={x.casefold() for x in names}
  def used(values):
   if not isinstance(values,list):return []
   return [v for v in values if _str(v) and v.strip().casefold() in known]
  words=[]
  for w in raw_words:
   if not isinstance(w,dict):words.append(w);continue
   pron={str(p.get('accent','')).upper():p.get('ipa') for p in (w.get('pronunciations') or []) if isinstance(p,dict)}
   syll=w.get('syllables') if isinstance(w.get('syllables'),dict) else {}
   root=w.get('word_root')
   root_affixes=[{'part':k,'value':v} for k,v in root.items() if _str(v)] if isinstance(root,dict) else (root if isinstance(root,list) else [])
   ex=w.get('example_sentence') if isinstance(w.get('example_sentence'),dict) else {}
   spell=[x.strip() for x in (w.get('accepted_spellings') or []) if _str(x)]
   pos=w.get('part_of_speech')
   words.append({**w,'en':w.get('english'),'zh':'；'.join(w.get('chinese_meanings',[])) if isinstance(w.get('chinese_meanings'),list) else w.get('chinese_meanings'),'part_of_speech':'；'.join(pos) if isinstance(pos,list) else pos,'ipa_us':pron.get('US') or None,'ipa_uk':pron.get('UK') or None,'syllables':syll.get('breakdown') or [],'stress':syll.get('stress_index'),'root_affixes':root_affixes,'collocations':w.get('common_collocations') or [],'examples':[{'en':ex['english'],'zh':ex['chinese']}] if _str(ex.get('english')) and _str(ex.get('chinese')) else [],'mnemonic':w.get('memory_association') or None,'spelling':'；'.join(spell) or None,'accepted_answers_en':spell or ([w.get('english')] if _str(w.get('english')) else []),'vocabulary_used':[w.get('english')] if _str(w.get('english')) else [],'needs_review':w.get('needs_review') if isinstance(w.get('needs_review'),bool) else True})
  t=g.get('target') if isinstance(g.get('target'),dict) else {}
  example=t.get('correct_example_en')
  in_example=[]
  if _str(example):
   lower=example.casefold()
   in_example=[name for name in names if re.search(r'(?<![A-Za-z])'+re.escape(name)+r'(?![A-Za-z])',lower,re.I)]
  target={**t,'type':g.get('group_type'),'en':example or t.get('english'),'zh':t.get('chinese'),'accepted_answers_en':[example] if _str(example) else [],'vocabulary_used':in_example,'needs_review':t.get('needs_review') if isinstance(t.get('needs_review'),bool) else True}
  def case(item):
   if not isinstance(item,dict):return item
   return {**item,'source_vocabulary_used':item.get('vocabulary_used'),'vocabulary_used':used(item.get('vocabulary_used')),'needs_review':item.get('needs_review') if isinstance(item.get('needs_review'),bool) else True}
  normalized.append({**g,'vocabulary':words,'target':target,'required_sentences':[case(x) for x in (g.get('sentences_to_memorize') or [])],'transfer_cases':[case(x) for x in (g.get('transfer_cases') or [])]})
 return {**data,'title':data.get('course_title'),'groups':normalized,'source_format':data.get('format_version','foundation_30_groups_course')}

def validate(data):
 errors=[]
 if not isinstance(data,dict): return ['根字段：必须是JSON对象']
 if not _str(data.get('title')): errors.append('title：必填文本')
 groups=data.get('groups')
 if not isinstance(groups,list) or len(groups)!=30: return errors+['groups：必须恰好包含30组']
 for gi,g in enumerate(groups,1):
  p=f'第{gi}组'
  if not isinstance(g,dict): errors.append(f'{p}：必须是对象');continue
  vocab=g.get('vocabulary')
  if not isinstance(vocab,list) or not vocab: errors.append(f'{p}.vocabulary：必须是非空数组')
  else:
   for vi,w in enumerate(vocab,1):
    if not isinstance(w,dict): errors.append(f'{p}.vocabulary[{vi}]：必须是对象');continue
    fields=('en','zh','part_of_speech','ipa_us','ipa_uk','syllables','stress','root_affixes','word_forms','collocations','examples','mnemonic','spelling','needs_review','accepted_answers_en','vocabulary_used')
    for k in fields:
     if k not in w:errors.append(f'{p}.vocabulary[{vi}].{k}：缺少字段；不适用请填null或空数组');continue
     if k in ('en','zh') and not _str(w.get(k)):errors.append(f'{p}.vocabulary[{vi}].{k}：必填文本')
     if k=='needs_review' and not isinstance(w[k],bool):errors.append(f'{p}.vocabulary[{vi}].needs_review：必须是布尔值')
     if k in ('ipa_us','ipa_uk','mnemonic','spelling','part_of_speech') and w[k] is not None and not _str(w[k]):errors.append(f'{p}.vocabulary[{vi}].{k}：请填文本或null')
     if k in ('syllables','root_affixes','word_forms','collocations') and w[k] is not None and not isinstance(w[k],list):errors.append(f'{p}.vocabulary[{vi}].{k}：请填数组或null')
     if k=='stress' and w[k] is not None and not isinstance(w[k],(int,str)):errors.append(f'{p}.vocabulary[{vi}].stress：请填重读音节序号/文本或null')
     if k=='examples' and w[k] is not None:
      if not isinstance(w[k],list):errors.append(f'{p}.vocabulary[{vi}].examples：请填数组或null')
      else:
       for ei,ex in enumerate(w[k],1):
        if not isinstance(ex,dict) or not _str(ex.get('en')) or not _str(ex.get('zh')):errors.append(f'{p}.vocabulary[{vi}].examples[{ei}]：需要en和zh文本')
     if k=='accepted_answers_en' and (not isinstance(w[k],list) or not w[k] or not all(_str(x) for x in w[k])):errors.append(f'{p}.vocabulary[{vi}].accepted_answers_en：必须是非空英文答案数组')
     if k=='vocabulary_used' and not _used(w[k],vocab):errors.append(f'{p}.vocabulary[{vi}].vocabulary_used：必须是本组词汇英文的数组')
  target=g.get('target')
  if not isinstance(target,dict): errors.append(f'{p}.target：必须是对象')
  else:
   for k in ('type','en','zh'):
    if not _str(target.get(k)): errors.append(f'{p}.target.{k}：必填文本')
   if target.get('type') not in ('rule','collocation','grammar'): errors.append(f'{p}.target.type：只能是rule/collocation/grammar')
   if not isinstance(target.get('accepted_answers_en'),list) or not target.get('accepted_answers_en') or not all(_str(x) for x in target['accepted_answers_en']):errors.append(f'{p}.target.accepted_answers_en：必须是非空英文答案数组')
   if not _used(target.get('vocabulary_used'),vocab):errors.append(f'{p}.target.vocabulary_used：必须是本组词汇英文的数组')
   if not isinstance(target.get('needs_review'),bool):errors.append(f'{p}.target.needs_review：必须是布尔值')
  for field,n in (('required_sentences',2),('transfer_cases',10)):
   arr=g.get(field)
   if not isinstance(arr,list) or len(arr)!=n: errors.append(f'{p}.{field}：必须恰好包含{n}项');continue
   for ix,item in enumerate(arr,1):
    label=f'{p}.{field}[{ix}]'
    if not isinstance(item,dict): errors.append(f'{label}：必须是对象');continue
    for k in ('prompt_zh','accepted_answers_en','vocabulary_used','needs_review'):
     if k not in item: errors.append(f'{label}.{k}：缺少字段')
    if not _str(item.get('prompt_zh')): errors.append(f'{label}.prompt_zh：必填文本')
    a=item.get('accepted_answers_en')
    if not isinstance(a,list) or not a or not all(_str(x) for x in a): errors.append(f'{label}.accepted_answers_en：必须是非空英文答案数组')
    if not _used(item.get('vocabulary_used'),vocab): errors.append(f'{label}.vocabulary_used：必须是本组词汇英文的数组')
    if not isinstance(item.get('needs_review'),bool):errors.append(f'{label}.needs_review：必须是布尔值')
 return errors

def _items(g):
 out=[]
 for i,w in enumerate(g['vocabulary']):
  details={k:v for k,v in w.items() if k not in ('en','zh')}
  out.append(('word',w['zh'],w['accepted_answers_en'][0],w['accepted_answers_en'],{'word':w,'content':details}))
 # 拼写阶段要看到例句中文；规则名 t['zh'] 仍留在 payload 里供讲解卡标题使用。
 t=g['target'];out.append(('focus',t.get('correct_example_zh') or t['zh'],t['en'],t['accepted_answers_en'],{'target':t}))
 for i,s in enumerate(g['required_sentences']):out.append(('sentence',s['prompt_zh'],s['accepted_answers_en'][0],s['accepted_answers_en'],s))
 for i,s in enumerate(g['transfer_cases']):out.append(('transfer',s['prompt_zh'],s['accepted_answers_en'][0],s['accepted_answers_en'],s))
 return out

def import_course(c,data,stamp):
 data=normalize_course(data)
 errors=validate(data)
 if errors: raise ValueError('\n'.join(errors[:100]))
 cid=str(uuid.uuid4());title=data['title'].strip()
 c.execute(text('INSERT INTO user_courses VALUES(:id,:title,:t,:j)'),dict(id=cid,title=title,t=stamp.isoformat(),j=json.dumps(data,ensure_ascii=False)))
 for gi,g in enumerate(data['groups']):
  gid=str(uuid.uuid4());c.execute(text('INSERT INTO user_course_groups VALUES(:id,:c,:p,:j)'),dict(id=gid,c=cid,p=gi,j=json.dumps(g,ensure_ascii=False)))
  for ii,(kind,prompt,answer,accepted,payload) in enumerate(_items(g)):
   iid=str(uuid.uuid4());c.execute(text('INSERT INTO user_course_items VALUES(:id,:c,:g,:gp,:ip,:kind,:p,:a,:aa,:j)'),dict(id=iid,c=cid,g=gid,gp=gi,ip=ii,kind=kind,p=prompt,a=answer,aa=json.dumps(accepted,ensure_ascii=False),j=json.dumps(payload,ensure_ascii=False)))
   c.execute(text('INSERT INTO user_learning_state(item_id) VALUES(:id)'),dict(id=iid))
 return {'id':cid,'title':title,'groups':30,'items':sum(len(_items(g)) for g in data['groups'])}

def local_day(stamp):return stamp.astimezone(ZONE).date()

def issued_counts(c,day):
 """今天已发放的条目数（含尚未自评的）：首条事件更早算复习，否则算新学。

 当天已评但还没离场的重练条目不算“今天首次进入复习”，不重复占用复习额度：
 它们当天被再次发出时由队列直接放行，不因额度归零而卡住。
 """
 review=c.execute(text(f"""SELECT COUNT(*) FROM user_learning_state s WHERE s.seen_day=:d
  AND EXISTS(SELECT 1 FROM user_learning_events e WHERE e.item_id=s.item_id AND e.day<:d)
  AND NOT (EXISTS(SELECT 1 FROM user_learning_events t WHERE t.item_id=s.item_id AND t.day=:d) AND NOT ({EXIT_SQL}))"""),dict(d=day)).scalar() or 0
 new=c.execute(text("""SELECT COUNT(*) FROM user_learning_state s WHERE s.seen_day=:d
  AND NOT EXISTS(SELECT 1 FROM user_learning_events e WHERE e.item_id=s.item_id AND e.day<:d)"""),dict(d=day)).scalar() or 0
 return int(review),int(new)

# 轮播窗口成员口径：还没学（new）不算；当天引入未自评、当天尚未离场的重练条目算；
# 被推到未来到期日的复习条目不算。2026-12-10 起「模糊」也直接改期到之后，当天不再计入。
WINDOW_WHERE="status NOT IN ('new','done') AND due_day IS NOT NULL AND due_day<=:d AND NOT (status='fuzzy' AND seen_day=:d AND fuzzy_today>1)"

def window_count(c,day):
 """当前同时在轮播的题量；与 next_item 的窗口判断同一口径。"""
 return c.execute(text(f'SELECT COUNT(*) FROM user_learning_state WHERE {WINDOW_WHERE}'),dict(d=day)).scalar() or 0

# 取题队列只保留一份 SQL：next_item 取题、queue_stats 计数都从这里拼，
# 保证“界面显示还能发多少”和“实际发得出来什么”永远是同一口径。
QUEUE_BASE="""SELECT i.*,u.created_at,s.status,s.due_day,s.seen_day,s.seen_count,s.remember_today,s.fuzzy_today,s.repeat_after_no,
   CASE WHEN s.status='new' THEN 'new'
        WHEN s.seen_day<:d THEN 'review'
        WHEN EXISTS(SELECT 1 FROM user_learning_events e WHERE e.item_id=s.item_id AND e.day<:d) THEN 'review'
        ELSE 'new' END AS quota_kind
  FROM user_course_items i JOIN user_learning_state s ON s.item_id=i.id JOIN user_courses u ON u.id=i.course_id"""
QUEUE_INNER=QUEUE_BASE+"""
  WHERE s.status!='done' AND (s.status='new' OR s.seen_day IS NULL OR (s.seen_day=:d AND s.status='learning' AND s.seen_count=0) OR (s.seen_day<:d AND (s.due_day IS NULL OR s.due_day<=:d) AND s.repeat_after_no<=:n) OR (s.seen_day=:d AND s.seen_count>0 AND s.due_day<=:d AND s.repeat_after_no<=:n AND s.fuzzy_today<=1))"""
QUEUE_OUTER="(seen_day=:d OR (quota_kind='review' AND :rl>0) OR (quota_kind='new' AND :nl>0))"
# 兜底队列：去掉“到点”间隔门槛。只有新学也发不出来时才用，保证复习池非空时绝不返回空队列。
# 仍然保留 due_day<=今天，因此今天已离场、改期到未来的条目不会被再次发出。
QUEUE_INNER_RELAXED=QUEUE_INNER.replace(' AND s.repeat_after_no<=:n','')

# 统一“离场”口径：今天评够次数，下一次到期排在明天或以后。
# 历史 fuzzy 行仍看 fuzzy_today>1；2026-12-10 起「模糊」写为 relearning + 未来到期日，走 due_day>今天。
EXIT_SQL="s.seen_day=:d AND ((s.status='fuzzy' AND s.fuzzy_today>1) OR (s.status<>'fuzzy' AND s.due_day IS NOT NULL AND s.due_day>:d))"
HISTORY_SQL="EXISTS(SELECT 1 FROM user_learning_events e WHERE e.item_id=s.item_id AND e.day<:d)"
# 「已复习」排除当天点过「模糊」的条目：模糊仍按 EXIT_SQL 改期离场，但不计入已复习。
FUZZY_TODAY_SQL="EXISTS(SELECT 1 FROM user_learning_events f WHERE f.item_id=s.item_id AND f.day=:d AND f.confidence='fuzzy')"
# 待复习：今天以前就学过、今天到期/已逾期/今天已碰过，且还没离场。
REVIEW_PENDING_SQL=f"s.status NOT IN ('new','done') AND {HISTORY_SQL} AND NOT ({EXIT_SQL}) AND (s.due_day IS NULL OR s.due_day<=:d OR s.seen_day=:d)"
# 逾期积压：到期日早于今天、还没离场。
OVERDUE_SQL=f"s.status NOT IN ('new','done') AND {HISTORY_SQL} AND NOT ({EXIT_SQL}) AND s.due_day IS NOT NULL AND s.due_day<:d"
# 待新学：今天以前没有任何学习事件（今天引入或尚未引入），且今天还没离场。
NEW_BACKLOG_SQL=f"s.status!='done' AND NOT ({HISTORY_SQL}) AND NOT ({EXIT_SQL})"

def day_exits(c,day):
 """按“离场”统计今天：已复习=以前学过且今天离场；已新学=今天引入且今天离场；
 待复习=今天未离场的复习条目（含一次没碰和评过没离场），逾期积压另算。"""
 row=c.execute(text(f"""SELECT
   SUM(CASE WHEN {HISTORY_SQL} AND {EXIT_SQL} AND NOT ({FUZZY_TODAY_SQL}) THEN 1 ELSE 0 END) review_done,
   SUM(CASE WHEN NOT ({HISTORY_SQL}) AND {EXIT_SQL} THEN 1 ELSE 0 END) new_done,
   SUM(CASE WHEN {REVIEW_PENDING_SQL} THEN 1 ELSE 0 END) review,
   SUM(CASE WHEN {OVERDUE_SQL} THEN 1 ELSE 0 END) overdue,
   SUM(CASE WHEN {NEW_BACKLOG_SQL} THEN 1 ELSE 0 END) new_backlog,
   SUM(CASE WHEN s.status='new' THEN 1 ELSE 0 END) unlearned
  FROM user_learning_state s"""),dict(d=day)).mappings().first()
 return {k:int((row or {}).get(k) or 0) for k in ('review_done','new_done','review','overdue','new_backlog','unlearned')}

def _queue_params(c,day,review_limit,new_limit,window):
 event_no=c.execute(text("SELECT value FROM user_learning_meta WHERE key='event_no'")).scalar() or 0
 review_issued,new_issued=issued_counts(c,day)
 # 当天额度按设置封顶：None 表示不限；已发放（seen_day=今天）的条目仍可重练，不重复占额度。
 review_left=1 if review_limit is None else max(0,int(review_limit)-review_issued)
 new_left=1 if new_limit is None else max(0,int(new_limit)-new_issued)
 # 轮播窗口只用于展示占用与限定复习取题范围；它不参与新学准入，也不会提前放新学。
 window=int(window or 0)
 count=window_count(c,day)
 full=window>0 and count>=window
 return dict(d=day,n=event_no,rl=review_left,nl=new_left),review_issued,new_issued,review_left,new_left,window,count,full

def queue_stats(c,stamp,review_limit=None,new_limit=None,window=None):
 """今天四项任务数：口径与 next_item 同一份 SQL 常量，供工具栏与计划页使用。
 待复习按“离场”算（今天未离场都算），待新学只看今日新学额度，不占复习额度。"""
 day=local_day(stamp).isoformat()
 _,_,_,review_left,new_left,window,count,full=_queue_params(c,day,review_limit,new_limit,window)
 exits=day_exits(c,day)
 # 复习没做完时待新学照常显示额度内的数量，只是暂时发不出来。
 new_quota=exits['new_backlog'] if new_limit is None else max(0,int(new_limit)-exits['new_done'])
 return dict(review=exits['review'],new=min(new_quota,exits['new_backlog']),
             review_done=exits['review_done'],new_done=exits['new_done'],
             overdue=exits['overdue'],unlearned=exits['unlearned'],
             review_left=review_left,new_left=new_left,
             window=window,window_count=count,full=full)

def next_item(c,stamp,review_limit=None,new_limit=None,window=None,skip_ids=None):
 day=local_day(stamp).isoformat()
 # 取题顺序只有两条硬规则：
 # 1) 间隔是硬门禁：到点的当天重练永远排在最前，任何未到点的条目都不能插队；
 # 2) 复习优先：只要还有可发的复习条目就只发复习；复习池清空或当日复习额度用完才开始新学。
 # 轮播窗口不再参与新学准入，参数只保留展示。
 params,_,_,_,_,window,count,full=_queue_params(c,day,review_limit,new_limit,window)
 scope=f' AND ({WINDOW_WHERE})' if full else ''
 # skip_ids 只用于前端预取：在同一份队列上排除已预取的条目，只读、不改变实际发题顺序。
 skip=''
 safe=[str(x) for x in (skip_ids or []) if isinstance(x,str) and 0<len(x)<=64][:20]
 if safe:
  skip=' AND id NOT IN ('+','.join(f':skip{i}' for i in range(len(safe)))+')'
  params.update({f'skip{i}':v for i,v in enumerate(safe)})
 review=c.execute(text(f"""SELECT * FROM ({QUEUE_INNER}) WHERE {QUEUE_OUTER} AND quota_kind='review'{scope}{skip}
  ORDER BY CASE WHEN seen_day=:d THEN 0 ELSE 1 END,repeat_after_no,created_at,group_position,item_position LIMIT 1"""),params).mappings().first()
 if review:return dict(review)
 # 2) 没有到点的复习：用新学垫位，让新学占住这些等待中的空位（新学仍受 daily-new-limit 限制）。
 #    复习优先只约束“到点”的复习；没到点的复习不能把整条队列锁死。
 row=c.execute(text(f"""SELECT * FROM ({QUEUE_INNER}) WHERE {QUEUE_OUTER} AND quota_kind='new'{skip}
  ORDER BY CASE WHEN seen_day=:d THEN 0 ELSE 1 END,created_at,group_position,item_position LIMIT 1"""),params).mappings().first()
 if row:return dict(row)
 # 3) 新学也发不出来（额度用完或已无 new 条目）：取消间隔门槛，把正在等间隔的复习直接发出。
 #    间隔门禁只在“还有别的题可发”时生效；这里不套轮播窗口，避免再次把队列卡成空。
 relaxed=c.execute(text(f"""SELECT * FROM ({QUEUE_INNER_RELAXED}) WHERE {QUEUE_OUTER} AND quota_kind='review'{skip}
  ORDER BY CASE WHEN seen_day=:d THEN 0 ELSE 1 END,repeat_after_no,created_at,group_position,item_position LIMIT 1"""),params).mappings().first()
 return dict(relaxed) if relaxed else None

def waiting_state(c,stamp,review_limit=None,new_limit=None,window=None):
 """复习池非空却一张也发不出来时的兜底说明。

 正常路径下 next_item 会把等间隔的复习放宽发出，只有复习额度用完等少数情况才会走到这里；
 此时必须告诉前端“还在排队”，不能当成今天已经做完。
 """
 day=local_day(stamp).isoformat()
 params,_,_,review_left,_,_,_,_=_queue_params(c,day,review_limit,new_limit,window)
 # 这里不套复习额度：额度用完时更要能被认出来“还有待复习”，否则会被误判成今日完成。
 row=c.execute(text(f"""SELECT COUNT(*) AS pending,MIN(s.repeat_after_no) AS next_no
  FROM user_learning_state s WHERE {REVIEW_PENDING_SQL}"""),params).mappings().first()
 pending=int((row or {}).get('pending') or 0)
 if pending<=0:return None
 next_no=(row or {}).get('next_no')
 gap=max(0,int(next_no)-int(params['n'])) if next_no else 0
 if review_left<=0:message=f'今日复习额度已用完，还有 {pending} 条待复习，明天继续。'
 elif gap>0:message=f'还有 {pending} 条复习在按间隔排队，约 {gap} 道题后回来。'
 else:message=f'还有 {pending} 条复习等待中。'
 return dict(reason='queue-waiting',pending=pending,next_gap=gap,message=message)
def due_string(day,gap):return (datetime.fromisoformat(day).date()+timedelta(days=gap)).isoformat()
def introduce(c,item_id,stamp,plan=None):
 plan=plan or review_plan()
 row=c.execute(text('SELECT s.status FROM user_learning_state s WHERE s.item_id=:id'),dict(id=item_id)).first()
 if not row:raise ValueError('学习内容不存在')
 if row[0]!='new':return {'introduced':False}
 day=local_day(stamp).isoformat()
 event_no=c.execute(text("SELECT value FROM user_learning_meta WHERE key='event_no'")).scalar() or 0
 repeat_gap=_repeat_gap(item_id,plan)
 # 引入不是一次答题：不推进 event_no。间隔只按真实评分计，否则新学阶段每引入
 # 一条都会替其他条目“走掉”一道间隔，题目里就会隔一两道就回来。
 c.execute(text("UPDATE user_learning_state SET status='learning',due_day=:d,seen_day=:d,updated_at=:t,repeat_after_no=:r WHERE item_id=:id"),dict(d=day,t=stamp.isoformat(),r=event_no+repeat_gap,id=item_id))
 return {'introduced':True}
STATE_COLUMNS=('status','due_day','seen_day','seen_count','remember_today','fuzzy_today','last_confidence','interval_index','repeat_after_no')

def _today_ratings(c,item_id,day,exclude=None):
 """今天这条已被评过几次（按 confidence 统计）；overwrite 时排除被替换的那一次。"""
 counts={cf:int(n) for cf,n in c.execute(text('SELECT confidence,COUNT(*) FROM user_learning_events WHERE item_id=:id AND day=:d GROUP BY confidence'),dict(id=item_id,d=day)).all()}
 if exclude and counts.get(exclude):counts[exclude]-=1
 return counts

def _day_start_status(c,item_id,day,fallback):
 """今天第一次评分前的状态：决定离场时间隔从哪一档推进。"""
 row=c.execute(text('SELECT pre_state FROM user_learning_events WHERE item_id=:id AND day=:d ORDER BY created_at,rowid LIMIT 1'),dict(id=item_id,d=day)).first()
 if not row or not row[0]:return fallback
 try:return (json.loads(row[0]) or {}).get('status') or fallback
 except (TypeError,ValueError):return fallback

def _next_state(prev,confidence,d,event_no,item_id,plan=None,today=None,start_status=None):
 plan=plan or review_plan()
 today=today or {}
 status=prev['status'] or 'new';seen=int(prev['seen_count'] or 0)
 same=prev['seen_day']==d
 remember=int(prev['remember_today'] or 0) if same else 0
 fuzzy=int(prev['fuzzy_today'] or 0) if same else 0
 idx=int(prev['interval_index'] or 0);due=None
 # 今天第一次评分前的状态决定间隔档位从哪推进；当天重练不重复进档。
 start=start_status or status
 need_remember=plan['exit_remember'];need_familiar=plan['exit_familiar']
 if confidence=='fuzzy':
  idx=0;remember=0
  # 「模糊」改为重新学习：当天不再排回，按记忆间隔首档改期到之后的复习。
  # 到期复习时首评前状态不是 remember，仍需两次「认识」重新进入复习。
  status='relearning';fuzzy=0;due=due_string(d,plan['memory'][0])
 elif confidence=='remember':
  count=int(today.get('remember',0))+1
  remember=count
  # 「认识」一般按 same-day-exit-remember 累计次数后推进；例外是已处于「认识」状态的复习项：
  # 当天首次点「认识」就直接推进间隔，不再要求当天第二次确认。
  # 但当天先点过「模糊」的条目仍按原次数重新确认，不能借此一次就过。
  if start=='remember' and not int(today.get('fuzzy',0)):
   need_remember=1
  exited_today=same and prev['last_confidence']=='remember' and prev['due_day'] and prev['due_day']>d
  if exited_today:
   # 兜底队列可能把今天已离场的条目再次发出；再点「认识」不重复进档。
   status='remember';due=prev['due_day'];fuzzy=0
  elif count>=need_remember:
   if start=='remember':idx=min(idx+1,len(plan['memory'])-1)
   else:idx=0
   status='remember';due=due_string(d,plan['memory'][idx]);fuzzy=0
  else:
   # 当天还没评够次数：保持档位、到期日放今天，队列当天再发一次。
   status='learning' if start=='learning' else 'remember';due=d;fuzzy=0
 else:
  count=int(today.get('familiar',0))+int(today.get('transfer',0))+1
  status='familiar' if confidence=='familiar' else 'transfer'
  if count>=need_familiar:
   if start in ('familiar','transfer'):idx=min(idx+1,len(plan['transfer'])-1)
   else:idx=0
   due=due_string(d,plan['transfer'][idx])
  else:
   # 当天还没评够次数：不推进间隔，只排当天重练。
   due=d
 repeat_gap=_repeat_gap(item_id,plan)
 # 只有当天还要重练（到期日仍是今天）的评分才需要按“隔几道题”排回。
 repeat_after=(event_no+repeat_gap) if due==d else 0
 return dict(status=status,due_day=due,seen_day=d,seen_count=seen+1,remember_today=remember,fuzzy_today=fuzzy,last_confidence=confidence,interval_index=idx,repeat_after_no=repeat_after)

def _write_state(c,item_id,state,stamp):
 c.execute(text('UPDATE user_learning_state SET status=:s,due_day=:due,seen_day=:d,seen_count=:n,remember_today=:r,fuzzy_today=:f,last_confidence=:cf,updated_at=:t,repeat_after_no=:rep,interval_index=:idx WHERE item_id=:id'),dict(s=state['status'],due=state['due_day'],d=state['seen_day'],n=state['seen_count'],r=state['remember_today'],f=state['fuzzy_today'],cf=state['last_confidence'],t=stamp.isoformat(),id=item_id,rep=state['repeat_after_no'],idx=state['interval_index']))

def submit(c,item_id,answer,confidence,stamp,plan=None):
 row=c.execute(text('SELECT i.*,s.* FROM user_course_items i JOIN user_learning_state s ON s.item_id=i.id WHERE i.id=:id'),dict(id=item_id)).mappings().first()
 if not row:raise ValueError('学习内容不存在')
 kind=row['item_type'];allowed=('fuzzy','remember','familiar') if kind=='word' else ('fuzzy','remember','transfer')
 if confidence not in allowed:raise ValueError('自评选项无效')
 accepted=json.loads(row['accepted_answers']);correct=normalize_answer(answer) in {normalize_answer(x) for x in accepted}
 if not correct:raise ValueError('答案与列出的标准答案不匹配，请先修正拼写')
 d=local_day(stamp).isoformat()
 prev={k:row[k] for k in STATE_COLUMNS}
 c.execute(text("UPDATE user_learning_meta SET value=value+1 WHERE key='event_no'"))
 event_no=c.execute(text("SELECT value FROM user_learning_meta WHERE key='event_no'")).scalar()
 state=_next_state(prev,confidence,d,event_no,item_id,plan,_today_ratings(c,item_id,d),_day_start_status(c,item_id,d,prev['status']))
 _write_state(c,item_id,state,stamp)
 c.execute(text('INSERT INTO user_learning_events(id,item_id,day,confidence,created_at,pre_state) VALUES(:id,:item,:day,:cf,:t,:p)'),dict(id=str(uuid.uuid4()),item=item_id,day=d,cf=confidence,t=stamp.isoformat(),p=json.dumps(prev,ensure_ascii=False)))
 return {'correct':True,'status':state['status'],'due_day':state['due_day'],'answer':row['answer']}

def overwrite(c,item_id,confidence,stamp,plan=None):
 """Replace the most recent rating instead of appending a conflicting one.

 Counters are rolled back to the snapshot stored with that event (legacy rows
 fall back to a subtraction), then the same transition is applied with the new
 confidence. seen_count stays net +1, event_no is not bumped and no new event
 row is created, so returning and continuing cannot double-count practice.
 """
 row=c.execute(text('SELECT i.item_type,t.* FROM user_course_items i JOIN user_learning_state t ON t.item_id=i.id WHERE i.id=:id'),dict(id=item_id)).mappings().first()
 if not row:raise ValueError('学习内容不存在')
 allowed=('fuzzy','remember','familiar') if row['item_type']=='word' else ('fuzzy','remember','transfer')
 if confidence not in allowed:raise ValueError('自评选项无效')
 ev=c.execute(text('SELECT id,day,confidence,pre_state FROM user_learning_events WHERE item_id=:id ORDER BY created_at DESC,rowid DESC LIMIT 1'),dict(id=item_id)).mappings().first()
 if not ev:raise ValueError('这条内容还没有自评记录，请先自评一次')
 if ev['confidence']==confidence:return {'updated':False,'status':row['status'],'last_confidence':confidence,'due_day':row['due_day']}
 prev=None
 if ev['pre_state']:
  try:prev=json.loads(ev['pre_state'])
  except (ValueError,TypeError):prev=None
 if prev is None:
  prev={k:row[k] for k in STATE_COLUMNS}
  prev['seen_count']=max(0,int(row['seen_count'] or 0)-1)
  idx=int(row['interval_index'] or 0)
  if ev['confidence'] in ('familiar','transfer'):prev['interval_index']=max(0,idx-1)
  elif ev['confidence']=='remember' and idx>0:prev['interval_index']=idx-1
  if row['seen_day']==ev['day']:
   if ev['confidence']=='fuzzy':prev['fuzzy_today']=max(0,int(row['fuzzy_today'] or 0)-1)
   elif ev['confidence']=='remember':prev['remember_today']=max(0,int(row['remember_today'] or 0)-1)
 event_no=c.execute(text("SELECT value FROM user_learning_meta WHERE key='event_no'")).scalar() or 0
 state=_next_state(prev,confidence,ev['day'],event_no,item_id,plan,_today_ratings(c,item_id,ev['day'],ev['confidence']),_day_start_status(c,item_id,ev['day'],prev['status']))
 _write_state(c,item_id,state,stamp)
 c.execute(text('UPDATE user_learning_events SET confidence=:cf,pre_state=:p WHERE id=:id'),dict(cf=confidence,p=json.dumps(prev,ensure_ascii=False),id=ev['id']))
 return {'updated':True,'status':state['status'],'last_confidence':confidence,'due_day':state['due_day'],'seen_count':state['seen_count']}
