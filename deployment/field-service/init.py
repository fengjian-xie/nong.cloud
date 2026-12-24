"""Generate per-install secrets. No default operator or sample tenant."""
import argparse, json, os, secrets, re
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('--domain',required=True,help='工作台 HTTPS 域名，不含协议')
p.add_argument('--center',required=True,help='业务中心全称')
p.add_argument('--code',required=True,help='六位区县编号')
p.add_argument('--admin',required=True,help='首位管理员账号')
p.add_argument('--name',required=True,help='管理员显示名称')
a=p.parse_args()
os.chdir(Path(__file__).resolve().parent)
os.umask(0o077)
if not re.fullmatch(r'(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}',a.domain):
    p.error('域名格式错误')
if not re.fullmatch('[0-9]{6}',a.code) or not re.fullmatch('[A-Za-z0-9][A-Za-z0-9._-]{2,63}',a.admin) or len(a.center)>120 or len(a.name)>100 or not a.center.strip() or not a.name.strip():
    p.error('请检查区县编号、名称与管理员账号')
if Path('.env').exists() or Path('private').exists():p.error('已存在安装配置，拒绝覆盖')
uid,gid=(os.getuid(),os.getgid()) if os.getuid()!=0 else (10001,10001)
Path('private').mkdir(mode=0o700)
m={'centerId':'xq-'+a.code,'name':a.center,'countyCode':a.code,'accounts':[{'username':a.admin,'name':a.name,'role':'center_admin','password':secrets.token_urlsafe(24)}]}
Path('private/accounts.json').write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n')
Path('.env').write_text(f'DOMAIN={a.domain}\nAPP_UID={uid}\nAPP_GID={gid}\n'+''.join(k+'='+secrets.token_hex(28)+'\n' for k in ('DB_ROOT','DB_DDL','DB_APP'))+'WECHAT_APPID=\nWECHAT_SECRET=\nXQ_MAP_BROWSER_KEY=\n')
if os.getuid()==0:
    os.chown('private',uid,gid)
    os.chown('private/accounts.json',uid,gid)
print('已写入本机私有配置。启动前核对 private/accounts.json 和 .env，勿提交、勿转发。')
