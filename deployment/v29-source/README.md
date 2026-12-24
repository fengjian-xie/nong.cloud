# V29 兼容后端源码

用于沿用正式库 V21 迁移历史的构建。请先核对目标库的 Flyway 历史。开发库 V10 是田间作业记录，兼容库 V10 是角色权限。脚本在独立目录补入后者，开发库 V10 至 V20 对应兼容库 V11 至 V21。其余迁移沿用原编号。脚本按清单核对全部 29 个 SQL 文件的 SHA-256，并为只读账号表的查询锁和静态资源目录应用补丁。它保留原工程和数据库。

准备 Python 3.9 或以上、patch、JDK 21 和 Maven。在仓库根目录执行以下命令，目标目录需尚未创建。

```sh
work=$(mktemp -d)
python3 deployment/v29-source/prepare.py "$work/backend"
mvn -B -ntp -f "$work/backend/pom.xml" package
```

产物位于目标目录的 `target/platform-1.0.0.jar`。打包时间可能影响整包摘要。测试脚本仅用于隔离环境，所需的合成身份由测试方提供。

## 财务台账只读

由独立迁移账号完成迁移，保存原权限后，撤销应用运行账号对 `xq_money_entries`、`xq_money_events` 的 INSERT、UPDATE、DELETE 和 TRUNCATE 权限，仅保留 SELECT。核对运行账号不拥有表，也不能通过角色继承或列授权写入。启用应用前用该账号验证查询成功、写入被拒。源码生成和 Maven 打包均不会执行这些数据库操作。
