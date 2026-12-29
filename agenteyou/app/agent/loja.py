"""Regras da compra, sem IA: o modelo pede, este código decide."""
import json, os, re, urllib.parse, urllib.request

API = os.getenv("LOJA_API", "https://d1akn7elu457t3.cloudfront.net/api")
SIM = re.compile(r"^\s*(sim|confirmo|confirmado|pode (confirmar|finalizar|fechar))(,? (pode )?(confirmar|finalizar|fechar))?[\s.!]*$", re.I)

def http(metodo, caminho, corpo=None):
    req = urllib.request.Request(API + caminho, method=metodo,
        data=json.dumps(corpo).encode() if corpo else None,
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)

class Sessao:
    def __init__(self, chamar=http):
        self.chamar, self.carrinho = chamar, {}
        self.turno, self.mensagem, self.revisao = 0, "", None

    def nova_mensagem(self, texto):
        self.turno, self.mensagem = self.turno + 1, texto

    def catalogo(self):
        return {p["id"]: p for p in self.chamar("GET", "/produtos?atualizar=1")}

    def buscar(self, frase):
        achados = self.chamar("GET", "/busca?q=" + urllib.parse.quote(frase))["resultados"]
        cat = self.catalogo()
        return [{k: cat[a["id"]][k] for k in ("id", "nome", "preco", "estoque", "descricao")}
                for a in achados if a["id"] in cat]

    def definir(self, produto_id, quantidade):
        p = self.catalogo().get(produto_id)
        if not p:
            return {"erro": "Produto inexistente"}
        maximo = int(min(10, p["estoque"]))
        if not 0 <= quantidade <= maximo:
            return {"erro": f"Quantidade deve ficar entre 0 e {maximo}"}
        if quantidade:
            self.carrinho[produto_id] = quantidade
        else:
            self.carrinho.pop(produto_id, None)
        self.revisao = None  # mudou o carrinho: precisa confirmar de novo
        return self.ver()

    def ver(self):
        cat = self.catalogo()
        itens = [{"id": i, "nome": cat[i]["nome"], "quantidade": q, "preco": cat[i]["preco"]}
                 for i, q in self.carrinho.items()]
        return {"itens": itens, "total": round(sum(x["preco"] * x["quantidade"] for x in itens), 2)}

    def revisar(self, nome, email):
        if not self.carrinho:
            return {"erro": "Carrinho vazio"}
        self.revisao = {"turno": self.turno, "cliente": {"nome": nome, "email": email}}
        return {**self.ver(), "instrucao": "Mostre o resumo e peça que responda 'sim' para confirmar."}

    def finalizar(self):
        r = self.revisao
        if not r or self.turno <= r["turno"] or not SIM.match(self.mensagem):
            return {"erro": "Sem confirmação explícita do cliente. Revise o pedido e espere o 'sim'."}
        itens = [{"produtoId": i, "quantidade": q} for i, q in self.carrinho.items()]
        pedido = self.chamar("POST", "/pedidos", {"cliente": r["cliente"], "itens": itens})
        self.carrinho, self.revisao = {}, None
        return pedido

    def status(self, pedido_id):
        return self.chamar("GET", "/pedidos/" + urllib.parse.quote(pedido_id, safe=""))
