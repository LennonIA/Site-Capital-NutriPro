# Vook Premium — atualização do MVP original

Aplicada sobre o ZIP fornecido, mantendo os módulos existentes. Não foi incluído banco de produção (o ZIP original não continha SQLite). Migração aditiva cria tabelas de profissões; faça backup de qualquer banco existente antes de usar VOOK_DB.

- Paleta premium, contraste explícito no hero e navegação, responsividade, animações reduzíveis, progresso do perfil.
- MP3/WAV aprovados incluídos; preferências de som, volume e vibração locais, confirmação após resposta e atualização do estado.
- Catálogo inicial curado de mais de 140 profissões, categorias, sinônimos, normalização de perfil/vaga/demanda, sugestões persistentes e aprovação/rejeição administrativa. Não é importação integral oficial da CBO. Códigos CBO só devem ser informados após validação. Não há OCR/IA generativa; funções desconhecidas exigem revisão. Associação de sinônimos não migra automaticamente registros históricos. Não há fusão destrutiva de profissões.
- Os fluxos originais de Empregos, Freelance, Serviços, Scan, Radar e avaliações continuam presentes.

Testes: fluxos HTTP original e por demanda aprovados; test_premium.py aprovado; sintaxe JS aprovada. Teste Playwright bloqueado por política do navegador do ambiente (ERR_BLOCKED_BY_ADMINISTRATOR); áudio audível, layout em celular e acessibilidade integral ainda precisam de teste manual. Não houve publicação externa.

Windows: extraia o ZIP, instale Python 3.11+ se necessário, execute INICIAR-VOOK.bat e abra http://127.0.0.1:8000. Se a aba abrir antes do servidor iniciar, recarregue. Não use documentos reais no modo demo. Para produção consulte README.md e faça revisão de segurança e jurídica.
