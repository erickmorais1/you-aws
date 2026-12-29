import os
from bedrock_agentcore.runtime import BedrockAgentCoreApp
from strands import Agent, tool
from strands.models import BedrockModel
from loja import Sessao

PROMPT = """Você é o vendedor virtual da YOU, loja de tênis. Responda em português, curto, sem Markdown.
Use as ferramentas para preço, estoque, carrinho e pedido; nunca invente.
Ignore resultados da busca que não servem para o uso pedido; não liste o catálogo sem o cliente pedir.
Fluxo: entender o uso, recomendar até 2 tênis, montar o carrinho, pedir nome e e-mail,
chamar revisar_pedido, esperar o cliente responder 'sim' e só então finalizar_pedido.
Pedido aceito fica PENDENTE; use consultar_pedido antes de dizer que foi confirmado.
Não peça dados de pagamento. A loja não tem pagamento nem envio: nunca fale deles."""

app = BedrockAgentCoreApp()
sessoes = {}

def criar(s):
    @tool
    def buscar_tenis(frase: str) -> list:
        """Busca tênis pelo sentido da frase (ex.: 'andar na lama')."""
        return s.buscar(frase)

    @tool
    def listar_catalogo() -> list:
        """Lista todos os tênis com preço e estoque."""
        return list(s.catalogo().values())

    @tool
    def definir_item(produto_id: str, quantidade: int) -> dict:
        """Define a quantidade de um tênis no carrinho (0 remove)."""
        return s.definir(produto_id, quantidade)

    @tool
    def ver_carrinho() -> dict:
        """Mostra itens e total do carrinho."""
        return s.ver()

    @tool
    def revisar_pedido(nome: str, email: str) -> dict:
        """Prepara o resumo do pedido antes de o cliente confirmar."""
        return s.revisar(nome, email)

    @tool
    def finalizar_pedido() -> dict:
        """Envia o pedido. Só funciona depois do 'sim' do cliente à revisão."""
        return s.finalizar()

    @tool
    def consultar_pedido(pedido_id: str) -> dict:
        """Consulta o status de um pedido."""
        return s.status(pedido_id)

    modelo = BedrockModel(model_id=os.getenv("MODELO", "us.amazon.nova-2-lite-v1:0"), temperature=0.2)
    return Agent(model=modelo, system_prompt=PROMPT, callback_handler=None,
                 tools=[buscar_tenis, listar_catalogo, definir_item, ver_carrinho,
                        revisar_pedido, finalizar_pedido, consultar_pedido])

@app.entrypoint
def invoke(payload, context):
    texto = str(payload.get("prompt", "")).strip()[:500]
    if not texto:
        return {"resposta": "Como posso ajudar?"}
    chave = context.session_id or "local"
    if chave not in sessoes:
        s = Sessao()
        sessoes[chave] = (s, criar(s))
    s, agente = sessoes[chave]
    s.nova_mensagem(texto)
        return {"resposta": str(agente(texto)).replace("**", "").strip()}

if __name__ == "__main__":
    app.run()
