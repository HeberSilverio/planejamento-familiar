import { createFileRoute } from "@tanstack/react-router";
import { LegalDocument } from "@/components/app/LegalDocument";

export const Route = createFileRoute("/privacidade")({
  head: () => ({ meta: [{ title: "Política de Privacidade — Discovery" }] }),
  component: () => (
    <LegalDocument
      title="Política de Privacidade"
      sections={[
        { heading: "1. Dados que coletamos", body: ["Nome, e-mail, telefone e os dados financeiros que você lança (receitas, despesas, contas, cartões, dívidas e objetivos)."] },
        { heading: "2. Finalidade", body: ["Os dados são usados para exibir e calcular o seu planejamento financeiro. Não vendemos seus dados e não os usamos para publicidade de terceiros."] },
        { heading: "3. Isolamento entre famílias", body: ["Cada família acessa apenas os próprios dados. O banco de dados aplica regras de segurança por usuário (Row Level Security)."] },
        { heading: "4. Seus direitos (LGPD)", body: ["Você pode confirmar, corrigir, exportar e pedir a exclusão dos seus dados a qualquer momento pelo canal de contato indicado no aplicativo."] },
        { heading: "5. Retenção", body: ["Mantemos os dados enquanto a conta estiver ativa. Após a exclusão da conta, removemos os dados pessoais, salvo obrigação legal de guarda."] },
      ]}
    />
  ),
});
